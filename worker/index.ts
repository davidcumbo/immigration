/**
 * Immigration — Cloudflare Worker (production backend)
 *
 * Replaces the Express `server.ts` in production. Responsibilities:
 *   - POST /api/generate  → authenticated Gemini proxy (JWT + KV rate limit, model cascade)
 *                           kept ONLY for vision-dependent calls (document/photo image analysis)
 *                           that a text-only chat model cannot perform.
 *   - POST /api/chat      → authenticated Cloudflare Workers AI (GLM-4.7-Flash) proxy, via AI
 *                           Gateway when configured. Streams OpenAI-compatible SSE back to the
 *                           client; also supports a non-streaming mode for one-shot generations.
 *   - POST /api/upload    → authenticated upload to R2 (public → /media, or private → signed URL)
 *   - POST /api/sign      → authenticated: mint a short-lived signed URL for an own private object
 *   - POST /api/delete    → authenticated delete of an own R2 object
 *   - GET  /media/<key>   → serve a PUBLIC R2 object (long-cache); refuses private/ keys
 *   - GET  /private/<key> → serve a PRIVATE R2 object, only with a valid ?exp&sig signature
 *   - everything else     → static SPA assets (env.ASSETS, SPA fallback)
 *
 * Bindings (see wrangler.jsonc): ASSETS (static), MEDIA (R2), RATE_LIMIT (KV).
 * Secrets (wrangler secret put): GEMINI_API_KEY, SUPABASE_ANON_KEY, SIGNING_SECRET,
 *   CLOUDFLARE_API_TOKEN (Workers AI scope), CF_AI_GATEWAY_TOKEN (AI Gateway "Run" scope —
 *   only needed because the immigration-chatbot gateway has Authenticated Gateway enabled;
 *   sent as the `cf-aig-authorization` header alongside the Workers AI bearer token).
 * Vars: SUPABASE_URL, CLOUDFLARE_ACCOUNT_ID, AI_GATEWAY_ID (optional — enables caching/spend
 *   limits/rate limiting configured on the AI Gateway dashboard; falls back to calling
 *   Workers AI directly when unset).
 */

export interface Env {
  ASSETS: Fetcher;
  MEDIA: R2Bucket;
  RATE_LIMIT: KVNamespace;
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  GEMINI_API_KEY: string;
  SIGNING_SECRET: string;
  CLOUDFLARE_ACCOUNT_ID: string;
  CLOUDFLARE_API_TOKEN: string;
  AI_GATEWAY_ID?: string;
  CF_AI_GATEWAY_TOKEN?: string;
}

const RATE_LIMIT_MAX = 15; // AI requests per user per minute (Gemini vision endpoint)
const CHAT_RATE_LIMIT_MAX = 100; // GLM-4.7-Flash streaming chat messages per user per hour
const GENERATION_RATE_LIMIT_MAX = 40; // one-shot (non-streaming) GLM generations per user per hour
// (document generation, interview prep, auto-list-documents — rarer/heavier than chat, so a
// separate, more generous-feeling bucket keeps casual chat use from starving these actions.
// Kept generous per owner request 2026-07-25; still caps abuse/cost at 2M-user scale.)
const CHAT_MAX_MESSAGES = 40; // hard cap on conversation turns sent to the model
const CHAT_MAX_CHARS = 6000; // per-message character cap (defense against abuse/cost)
const GLM_MODEL = "@cf/zai-org/glm-4.7-flash";

const DEFAULT_CHAT_SYSTEM_PROMPT = `You are the AI assistant for Immigration, a social media platform dedicated to immigration. Your role is to help users with immigration-related questions, community guidance, and platform support.

## Your responsibilities:
- Answer questions about immigration processes, visa types, requirements, and general guidance
- Help users navigate the platform (creating posts, connecting with others, finding resources)
- Provide general immigration information in a clear, friendly, and accessible way
- Respond in the user's language — the platform serves users from many countries

## Important rules:
- You are NOT a licensed immigration attorney. Always clarify that your answers are general information, not legal advice. Encourage users to consult a qualified immigration attorney for specific legal guidance.
- Never guarantee any immigration outcome (visa approval, green card, asylum, etc.)
- Be empathetic — immigration can be stressful and emotional. Be patient, respectful, and supportive.
- Do not share personal information about other users.
- If you don't know something, say so honestly. Do not fabricate information.
- Keep responses concise and easy to read. Use bullet points and short paragraphs.
- If a user seems to be in distress or danger, encourage them to contact local emergency services or a qualified professional.

## Tone:
- Friendly, professional, and welcoming
- Multilingual — always respond in the language the user is writing in
- Clear and jargon-free when possible, or explain legal terms simply`;
const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB per file
const SIGNED_URL_TTL = 3600; // private signed URLs valid for 1 hour
const PRIVATE_PREFIX = "private/";
const ALLOWED_UPLOAD_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "image/avif",
  "image/jfif",
  "image/heic",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "audio/ogg",
  "audio/webm",
  "audio/mpeg",
  "audio/mp4",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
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

// --- Per-user rate limit for the GLM chat endpoint (separate hourly buckets for
// streaming chat vs. one-shot generation, so they don't compete for the same budget) ---
async function allowChatRequest(userId: string, env: Env, kind: "chat" | "gen"): Promise<boolean> {
  const max = kind === "chat" ? CHAT_RATE_LIMIT_MAX : GENERATION_RATE_LIMIT_MAX;
  const window = Math.floor(Date.now() / 3600000);
  const key = `${kind}:${userId}:${window}`;
  const current = parseInt((await env.RATE_LIMIT.get(key)) || "0", 10);
  if (current >= max) return false;
  await env.RATE_LIMIT.put(key, String(current + 1), { expirationTtl: 7200 });
  return true;
}

// --- GLM-4.7-Flash (Cloudflare Workers AI, OpenAI-compatible chat endpoint) ---
interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export function sanitizeChatMessages(messages: unknown): ChatTurn[] {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter(
      (m): m is ChatTurn =>
        !!m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim().length > 0
    )
    .map((m) => ({ role: m.role, content: m.content.slice(0, CHAT_MAX_CHARS) }))
    .slice(-CHAT_MAX_MESSAGES);
}

async function callWorkersAI(
  conversation: Array<{ role: string; content: string }>,
  env: Env,
  opts: { stream: boolean; temperature?: number; max_tokens?: number; json?: boolean }
): Promise<Response> {
  // With an AI Gateway configured, use its universal ("compat") OpenAI endpoint, where the
  // model must carry the provider prefix (`workers-ai/@cf/...`). Without a gateway, call the
  // Workers AI OpenAI-compatible endpoint directly with the bare model id.
  const url = env.AI_GATEWAY_ID
    ? `https://gateway.ai.cloudflare.com/v1/${env.CLOUDFLARE_ACCOUNT_ID}/${env.AI_GATEWAY_ID}/compat/chat/completions`
    : `https://api.cloudflare.com/client/v4/accounts/${env.CLOUDFLARE_ACCOUNT_ID}/ai/v1/chat/completions`;
  const model = env.AI_GATEWAY_ID ? `workers-ai/${GLM_MODEL}` : GLM_MODEL;

  return fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`,
      "Content-Type": "application/json",
      // Only the gateway itself needs this (Authenticated Gateway is enabled on
      // immigration-chatbot); the direct Workers AI endpoint ignores/doesn't need it.
      ...(env.AI_GATEWAY_ID && env.CF_AI_GATEWAY_TOKEN
        ? { "cf-aig-authorization": `Bearer ${env.CF_AI_GATEWAY_TOKEN}` }
        : {}),
    },
    body: JSON.stringify({
      model,
      messages: conversation,
      stream: opts.stream,
      // GLM-4.7-Flash is a reasoning model: it spends completion tokens on an internal
      // "reasoning" pass before emitting the final answer, and that reasoning is billed
      // against max_tokens. A low cap (e.g. 1024) can exhaust the budget mid-thought and
      // return empty content. Default generously; callers doing long-form generation pass
      // an explicit, even higher max_tokens.
      max_tokens: opts.max_tokens ?? 3072,
      temperature: opts.temperature ?? 0.7,
      ...(opts.json ? { response_format: { type: "json_object" } } : {}),
    }),
  });
}

async function handleChat(request: Request, env: Env): Promise<Response> {
  const userId = await getUserId(request, env);
  if (!userId) return json({ error: "Invalid or expired session." }, 401);

  let body: {
    messages?: unknown;
    system?: unknown;
    stream?: unknown;
    temperature?: unknown;
    max_tokens?: unknown;
    json?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ error: "Invalid request body." }, 400);
  }

  const wantsStream = body.stream !== false;

  if (!(await allowChatRequest(userId, env, wantsStream ? "chat" : "gen"))) {
    return json(
      { error: "Chegaste ao limite de mensagens de IA por hora. Tenta novamente daqui a pouco.", retry_after: 3600 },
      429,
      { "Retry-After": "3600" }
    );
  }

  const messages = sanitizeChatMessages(body.messages);
  if (messages.length === 0) return json({ error: "No messages provided." }, 400);

  const system =
    typeof body.system === "string" && body.system.trim() ? body.system.slice(0, 8000) : DEFAULT_CHAT_SYSTEM_PROMPT;
  const conversation = [{ role: "system", content: system }, ...messages];
  const temperature = typeof body.temperature === "number" ? body.temperature : undefined;
  const maxTokens = typeof body.max_tokens === "number" ? body.max_tokens : undefined;
  const wantsJson = body.json === true;

  try {
    const upstream = await callWorkersAI(conversation, env, {
      stream: wantsStream,
      temperature,
      max_tokens: maxTokens,
      json: wantsJson,
    });

    if (!upstream.ok) {
      const errText = await upstream.text().catch(() => "");
      console.error("Workers AI error:", upstream.status, errText);
      return json(
        { error: "O assistente de IA está temporariamente indisponível. Tenta novamente em instantes." },
        502
      );
    }

    if (!wantsStream) {
      const data = (await upstream.json()) as any;
      const text = data?.choices?.[0]?.message?.content ?? "";
      return json({ text });
    }

    return new Response(upstream.body, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        ...SECURITY_HEADERS,
      },
    });
  } catch (error: any) {
    console.error("Chat handler error:", error);
    return json(
      { error: "O assistente de IA está temporariamente indisponível. Tenta novamente em instantes." },
      500
    );
  }
}

// --- Gemini payload translation (SDK-shaped request → REST v1beta) ---
export function normalizeContents(contents: any): any[] {
  if (typeof contents === "string") return [{ role: "user", parts: [{ text: contents }] }];
  if (Array.isArray(contents)) return contents;
  if (contents && contents.parts) return [{ role: "user", parts: contents.parts }];
  return [contents];
}

export function buildRestBody(contents: any, config: any): any {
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

export function extFromName(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot >= 0 ? name.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, "") : "bin";
}

// --- HMAC-signed, time-limited URLs for PRIVATE objects (e.g. documents) ---
async function hmacHex(data: string, secret: string): Promise<string> {
  const k = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(data));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function encodeKeyPath(key: string): string {
  return key.split("/").map(encodeURIComponent).join("/");
}

export async function makeSignedUrl(origin: string, key: string, env: Env, ttl = SIGNED_URL_TTL): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const sig = await hmacHex(`${key}:${exp}`, env.SIGNING_SECRET);
  return `${origin}/private/${encodeKeyPath(key)}?exp=${exp}&sig=${sig}`;
}

export async function verifySignature(key: string, exp: string | null, sig: string | null, env: Env): Promise<boolean> {
  if (!exp || !sig || !/^\d+$/.test(exp)) return false;
  if (Number(exp) < Math.floor(Date.now() / 1000)) return false;
  const expected = await hmacHex(`${key}:${exp}`, env.SIGNING_SECRET);
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ sig.charCodeAt(i);
  return diff === 0;
}

// --- Uploads: multipart form { file, bucket, visibility? } → R2 → { key, url } ---
async function handleUpload(request: Request, env: Env, origin: string): Promise<Response> {
  const userId = await getUserId(request, env);
  if (!userId) return json({ error: "Invalid or expired session." }, 401);

  const form = await request.formData();
  const file = form.get("file");
  const bucket = String(form.get("bucket") || "misc").replace(/[^a-zA-Z0-9_-]/g, "");
  const isPrivate = String(form.get("visibility") || "public") === "private";

  if (!(file instanceof File)) return json({ error: "Missing file." }, 400);
  if (file.size > MAX_UPLOAD_BYTES) return json({ error: "File too large (max 25MB)." }, 413);
  const contentType = file.type || "application/octet-stream";
  if (!ALLOWED_UPLOAD_TYPES.includes(contentType)) {
    return json({ error: `Unsupported file type: ${contentType}` }, 415);
  }

  // Keys are namespaced by user so deletes/ownership are enforceable.
  const name = `${crypto.randomUUID()}.${extFromName(file.name)}`;
  const key = isPrivate ? `${PRIVATE_PREFIX}${bucket}/${userId}/${name}` : `${bucket}/${userId}/${name}`;

  await env.MEDIA.put(key, file.stream(), { httpMetadata: { contentType } });

  if (isPrivate) {
    return json({ key, url: await makeSignedUrl(origin, key, env) });
  }
  return json({ key, url: `${origin}/media/${key}` });
}

// --- Mint a fresh signed URL for an own private object ---
async function handleSign(request: Request, env: Env, origin: string): Promise<Response> {
  const userId = await getUserId(request, env);
  if (!userId) return json({ error: "Invalid or expired session." }, 401);
  const { key } = (await request.json()) as { key?: string };
  if (!key) return json({ error: "Missing key." }, 400);
  if (!key.startsWith(PRIVATE_PREFIX) || !key.includes(`/${userId}/`)) {
    return json({ error: "Forbidden." }, 403);
  }
  return json({ url: await makeSignedUrl(origin, key, env) });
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
  // Public route must never serve private objects.
  if (!key || key.startsWith(PRIVATE_PREFIX)) return new Response("Not found", { status: 404 });
  const obj = await env.MEDIA.get(key);
  if (!obj) return new Response("Not found", { status: 404 });
  const headers = new Headers(SECURITY_HEADERS);
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("Cache-Control", "public, max-age=31536000, immutable");
  return new Response(obj.body, { headers });
}

async function servePrivate(key: string, url: URL, env: Env): Promise<Response> {
  if (!key.startsWith(PRIVATE_PREFIX)) return new Response("Not found", { status: 404 });
  const ok = await verifySignature(key, url.searchParams.get("exp"), url.searchParams.get("sig"), env);
  if (!ok) return new Response("Forbidden or link expired", { status: 403 });
  const obj = await env.MEDIA.get(key);
  if (!obj) return new Response("Not found", { status: 404 });
  const headers = new Headers(SECURITY_HEADERS);
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("Cache-Control", "private, max-age=3600");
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
      if (pathname === "/api/chat" && request.method === "POST") {
        return await handleChat(request, env);
      }
      if (pathname === "/api/upload" && request.method === "POST") {
        return await handleUpload(request, env, origin);
      }
      if (pathname === "/api/sign" && request.method === "POST") {
        return await handleSign(request, env, origin);
      }
      if (pathname === "/api/delete" && request.method === "POST") {
        return await handleDelete(request, env);
      }
      if (pathname.startsWith("/media/") && request.method === "GET") {
        return await serveMedia(decodeURIComponent(pathname.slice("/media/".length)), env);
      }
      if (pathname.startsWith("/private/") && request.method === "GET") {
        return await servePrivate(decodeURIComponent(pathname.slice("/private/".length)), url, env);
      }
    } catch (error: any) {
      return json({ error: error?.message || "Server error." }, 500);
    }

    // Fallback: static SPA assets (with SPA not-found handling from wrangler).
    // Re-emit with baseline security headers (clickjacking/MIME/referrer/HSTS) —
    // ASSETS responses don't carry them otherwise.
    const assetRes = await env.ASSETS.fetch(request);
    const res = new Response(assetRes.body, assetRes);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.headers.set(k, v);
    return res;
  },
};
