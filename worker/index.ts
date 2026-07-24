/**
 * EDX Immigration — Cloudflare Worker (production backend)
 *
 * Replaces the Express `server.ts` in production. Responsibilities:
 *   - POST /api/generate  → authenticated Gemini proxy (JWT + KV rate limit, model cascade)
 *   - POST /api/upload    → authenticated file upload to R2, returns a same-origin /media URL
 *   - POST /api/delete    → authenticated delete of an own R2 object
 *   - GET  /media/<key>   → serve an R2 object (long-cache, immutable)
 *   - everything else     → static SPA assets (env.ASSETS, SPA fallback)
 *
 * Bindings (see wrangler.jsonc): ASSETS (static), MEDIA (R2), RATE_LIMIT (KV).
 * Secrets (wrangler secret put): GEMINI_API_KEY, SUPABASE_ANON_KEY.
 * Vars: SUPABASE_URL.
 */

export interface Env {
  ASSETS: Fetcher;
  MEDIA: R2Bucket;
  RATE_LIMIT: KVNamespace;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  GEMINI_API_KEY: string;
}

const RATE_LIMIT_MAX = 15; // AI requests per user per minute
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB per file
const ALLOWED_UPLOAD_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/jfif",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "audio/ogg",
  "audio/webm",
  "audio/mpeg",
  "audio/mp4",
  "application/pdf",
];

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...SECURITY_HEADERS, ...extra },
  });
}

// --- Auth: validate a Supabase access token, returns the user id or null ---
async function getUserId(request: Request, env: Env): Promise<string | null> {
  const auth = request.headers.get("Authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return null;
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${token}`, apikey: env.SUPABASE_ANON_KEY },
  });
  if (!r.ok) return null;
  const user = (await r.json()) as { id?: string };
  return user?.id ?? null;
}

// --- Per-user rate limit backed by KV (approximate; eventually consistent) ---
async function allowRequest(userId: string, env: Env): Promise<boolean> {
  const window = Math.floor(Date.now() / 60000);
  const key = `rl:${userId}:${window}`;
  const current = parseInt((await env.RATE_LIMIT.get(key)) || "0", 10);
  if (current >= RATE_LIMIT_MAX) return false;
  await env.RATE_LIMIT.put(key, String(current + 1), { expirationTtl: 120 });
  return true;
}

// --- Gemini payload translation (SDK-shaped request → REST v1beta) ---
function normalizeContents(contents: any): any[] {
  if (typeof contents === "string") return [{ role: "user", parts: [{ text: contents }] }];
  if (Array.isArray(contents)) return contents;
  if (contents && contents.parts) return [{ role: "user", parts: contents.parts }];
  return [contents];
}

function buildRestBody(contents: any, config: any): any {
  const body: any = { contents: normalizeContents(contents) };
  const gc: any = {};
  if (config?.temperature != null) gc.temperature = config.temperature;
  if (config?.topP != null) gc.topP = config.topP;
  if (config?.maxOutputTokens != null) gc.maxOutputTokens = config.maxOutputTokens;
  if (config?.responseMimeType) gc.responseMimeType = config.responseMimeType;
  if (Object.keys(gc).length) body.generationConfig = gc;
  if (config?.systemInstruction) {
    body.systemInstruction =
      typeof config.systemInstruction === "string"
        ? { parts: [{ text: config.systemInstruction }] }
        : config.systemInstruction;
  }
  return body;
}

async function callGemini(model: string, body: any, env: Env): Promise<string> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`;
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) {
    const errText = await r.text();
    const err = new Error(`Gemini ${r.status}: ${errText}`);
    (err as any).status = r.status;
    throw err;
  }
  const data = (await r.json()) as any;
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  return parts.map((p: any) => p?.text ?? "").filter(Boolean).join("");
}

async function handleGenerate(request: Request, env: Env): Promise<Response> {
  const userId = await getUserId(request, env);
  if (!userId) return json({ error: "Invalid or expired session." }, 401);

  if (!(await allowRequest(userId, env))) {
    return json({ error: "Too many AI requests. Please wait a moment.", retry_after: 60 }, 429, {
      "Retry-After": "60",
    });
  }

  const { model, contents, config } = (await request.json()) as any;
  const body = buildRestBody(contents, config);

  // Model cascade to survive 429/503/quota errors.
  const cascade = Array.from(
    new Set([
      model || "gemini-3.5-flash",
      "gemini-3.1-flash-lite",
      "gemini-2.5-flash",
      "gemini-1.5-flash",
      "gemini-1.5-pro",
    ])
  );

  let lastError: any = null;
  for (let attempt = 0; attempt < cascade.length; attempt++) {
    const chosen = cascade[attempt];
    try {
      const text = await callGemini(chosen, body, env);
      return json({ text });
    } catch (error: any) {
      lastError = error;
      const s = error?.status;
      const transient = s === 429 || s === 503 || s === 500;
      if (!transient) break; // bad request etc. — stop wasting the cascade
      await new Promise((res) => setTimeout(res, Math.min(2 ** attempt * 500, 4000)));
    }
  }
  return json({ error: lastError?.message || "Failed to generate content." }, 500);
}

// --- Uploads: multipart form { file, bucket, path? } → R2 → { url } ---
function extFromName(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "") : "bin";
}

async function handleUpload(request: Request, env: Env, origin: string): Promise<Response> {
  const userId = await getUserId(request, env);
  if (!userId) return json({ error: "Invalid or expired session." }, 401);

  const form = await request.formData();
  const file = form.get("file");
  const bucket = String(form.get("bucket") || "misc").replace(/[^a-zA-Z0-9_-]/g, "");
  const subPath = String(form.get("path") || "").replace(/^\/+|\.\./g, "");

  if (!(file instanceof File)) return json({ error: "Missing file." }, 400);
  if (file.size > MAX_UPLOAD_BYTES) return json({ error: "File too large (max 25MB)." }, 413);
  const contentType = file.type || "application/octet-stream";
  if (!ALLOWED_UPLOAD_TYPES.includes(contentType)) {
    return json({ error: `Unsupported file type: ${contentType}` }, 415);
  }

  // Key always namespaced by user so deletes/ownership are enforceable.
  const name = subPath || `${crypto.randomUUID()}.${extFromName(file.name)}`;
  const key = `${bucket}/${userId}/${name}`;

  await env.MEDIA.put(key, file.stream(), {
    httpMetadata: { contentType },
  });

  return json({ key, url: `${origin}/media/${key}` });
}

async function handleDelete(request: Request, env: Env): Promise<Response> {
  const userId = await getUserId(request, env);
  if (!userId) return json({ error: "Invalid or expired session." }, 401);
  const { key } = (await request.json()) as { key?: string };
  if (!key) return json({ error: "Missing key." }, 400);
  // Only allow deleting objects the user owns (key contains /<userId>/).
  if (!key.includes(`/${userId}/`)) return json({ error: "Forbidden." }, 403);
  await env.MEDIA.delete(key);
  return json({ ok: true });
}

async function serveMedia(key: string, env: Env): Promise<Response> {
  if (!key) return new Response("Not found", { status: 404 });
  const obj = await env.MEDIA.get(key);
  if (!obj) return new Response("Not found", { status: 404 });
  const headers = new Headers(SECURITY_HEADERS);
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  return new Response(obj.body, { headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname, origin } = url;

    try {
      if (pathname === "/api/generate" && request.method === "POST") {
        return await handleGenerate(request, env);
      }
      if (pathname === "/api/upload" && request.method === "POST") {
        return await handleUpload(request, env, origin);
      }
      if (pathname === "/api/delete" && request.method === "POST") {
        return await handleDelete(request, env);
      }
      if (pathname.startsWith("/media/") && request.method === "GET") {
        return await serveMedia(decodeURIComponent(pathname.slice("/media/".length)), env);
      }
    } catch (error: any) {
      return json({ error: error?.message || "Server error." }, 500);
    }

    // Fallback: static SPA assets (with SPA not-found handling from wrangler).
    return env.ASSETS.fetch(request);
  },
};
