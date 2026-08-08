import express from "express";
import path from "path";
import { Readable } from "stream";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";

dotenv.config();

// Server-side Supabase client used only to validate user access tokens.
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
const supabaseAuth =
  SUPABASE_URL && SUPABASE_ANON_KEY
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

// Per-user in-memory rate limiter (fixed window). Single-instance only; when the
// app is scaled to multiple instances behind a load balancer, move these counters
// to a shared store (e.g. Upstash Redis) so limits are enforced globally.
const RATE_LIMIT_MAX = 15;
const RATE_LIMIT_WINDOW_MS = 60_000;
const rateBuckets = new Map<string, { count: number; windowStart: number }>();

function checkRateLimit(userId: string): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  const bucket = rateBuckets.get(userId);
  if (!bucket || now - bucket.windowStart >= RATE_LIMIT_WINDOW_MS) {
    rateBuckets.set(userId, { count: 1, windowStart: now });
    return { allowed: true, retryAfter: 0 };
  }
  bucket.count += 1;
  if (bucket.count > RATE_LIMIT_MAX) {
    return {
      allowed: false,
      retryAfter: Math.ceil((bucket.windowStart + RATE_LIMIT_WINDOW_MS - now) / 1000),
    };
  }
  return { allowed: true, retryAfter: 0 };
}

// --- GLM-4.7-Flash chat (mirrors worker/index.ts's /api/chat for local `npm run dev`) ---
const CHAT_RATE_LIMIT_MAX = 100; // streaming chat messages per user per hour
const CHAT_RATE_LIMIT_WINDOW_MS = 3_600_000;
const CHAT_MAX_MESSAGES = 40;
const CHAT_MAX_CHARS = 6000;
const GLM_MODEL = "@cf/zai-org/glm-4.7-flash";
const chatRateBuckets = new Map<string, { count: number; windowStart: number }>();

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

function checkChatRateLimit(userId: string): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  const bucket = chatRateBuckets.get(userId);
  if (!bucket || now - bucket.windowStart >= CHAT_RATE_LIMIT_WINDOW_MS) {
    chatRateBuckets.set(userId, { count: 1, windowStart: now });
    return { allowed: true, retryAfter: 0 };
  }
  bucket.count += 1;
  if (bucket.count > CHAT_RATE_LIMIT_MAX) {
    return {
      allowed: false,
      retryAfter: Math.ceil((bucket.windowStart + CHAT_RATE_LIMIT_WINDOW_MS - now) / 1000),
    };
  }
  return { allowed: true, retryAfter: 0 };
}

function sanitizeChatMessages(messages: unknown): { role: "user" | "assistant"; content: string }[] {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter(
      (m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim()
    )
    .map((m) => ({ role: m.role, content: String(m.content).slice(0, CHAT_MAX_CHARS) }))
    .slice(-CHAT_MAX_MESSAGES);
}

// --- AI credits (mirrors worker/index.ts) ------------------------------------------------
// Both RPCs are self-scoped via auth.uid() in Postgres — we forward the caller's own bearer
// token, so no elevated key is involved. Credits are debited BEFORE the model is called, so a
// drained wallet never triggers real AI spend.
type AIFeature = "glm_chat" | "gemini_generate" | "gemini_vision";

// Flat shape rather than a discriminated union: this project's tsconfig has strictNullChecks
// off, so union narrowing on a boolean literal doesn't apply here.
interface CreditResult {
  ok: boolean;
  transactionId?: string;
  newBalance?: number;
  status?: number;
  error?: string;
}

async function callUserRpc(fn: string, args: Record<string, unknown>, token: string) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      apikey: SUPABASE_ANON_KEY as string,
    },
    body: JSON.stringify(args),
  });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

// Mirrors the Worker's compliance lock so local dev behaves like production
// (see supabase/migrations/20260726000002_forced_compliance.sql).
async function hasPendingCompliance(token: string): Promise<boolean> {
  try {
    const { ok, data } = await callUserRpc("has_pending_compliance", {}, token);
    return ok && data === true;
  } catch {
    return false;
  }
}

const COMPLIANCE_LOCK_MESSAGE =
  "Conta bloqueada: conclui a verificação exigida pela administração (foto ou localização) para continuar.";

async function deductCredits(token: string, feature: AIFeature): Promise<CreditResult> {
  const { ok, data } = await callUserRpc("deduct_ai_credits", { p_feature: feature }, token);
  if (ok && data?.success) {
    return { ok: true, transactionId: data.transaction_id, newBalance: data.new_balance };
  }
  if (data?.code === "D0004") {
    return { ok: false, status: 402, error: "Créditos de IA insuficientes. Compra mais créditos para continuar." };
  }
  if (data?.code === "42501") {
    return { ok: false, status: 401, error: "Sessão inválida ou expirada." };
  }
  console.error("deduct_ai_credits failed:", data);
  return { ok: false, status: 500, error: "Não foi possível processar os créditos de IA." };
}

// Reverses a SPECIFIC prior deduction by transaction id. Best-effort — a refund failure must
// never mask the original AI-call error from the user.
async function refundCredits(token: string, transactionId: string, reason: string): Promise<void> {
  try {
    const { ok, data } = await callUserRpc(
      "refund_ai_credits",
      { p_transaction_id: transactionId, p_reason: reason },
      token
    );
    if (!ok) console.error("refund_ai_credits failed:", data);
  } catch (error) {
    console.error("refund_ai_credits threw:", error);
  }
}

function isVisionRequest(contents: any): boolean {
  try {
    const arr = Array.isArray(contents) ? contents : [contents];
    return arr.some(
      (c) =>
        Array.isArray(c?.parts) &&
        c.parts.some((p: any) => p?.inlineData || p?.inline_data || p?.fileData || p?.file_data)
    );
  } catch {
    return false;
  }
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Baseline security headers (non-breaking; edge/CSP hardening handled by Cloudflare).
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    res.setHeader("X-DNS-Prefetch-Control", "off");
    next();
  });

  // Set up JSON body parser with a large limit for base64 images/documents
  app.use(express.json({ limit: "50mb" }));

  // API routes FIRST
  app.post("/api/generate", async (req, res) => {
    try {
      // --- Authentication: require a valid Supabase session token ---
      if (!supabaseAuth) {
        return res.status(500).json({ error: "Auth is not configured on the server." });
      }
      const authHeader = req.headers.authorization || "";
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
      if (!token) {
        return res.status(401).json({ error: "Missing authentication token." });
      }
      const { data: userData, error: userErr } = await supabaseAuth.auth.getUser(token);
      if (userErr || !userData?.user) {
        return res.status(401).json({ error: "Invalid or expired session." });
      }

      // --- Per-user rate limiting ---
      const rl = checkRateLimit(userData.user.id);
      if (!rl.allowed) {
        res.setHeader("Retry-After", String(rl.retryAfter));
        return res.status(429).json({
          error: "Too many AI requests. Please wait a moment and try again.",
          retry_after: rl.retryAfter,
        });
      }

      if (await hasPendingCompliance(token)) {
        return res.status(423).json({ error: COMPLIANCE_LOCK_MESSAGE });
      }

      const { model, contents, config } = req.body;
      const apiKey = process.env.GEMINI_API_KEY;

      if (!apiKey) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not defined in the environment." });
      }

      // --- AI credits: debit BEFORE calling Gemini ---
      const deduction = await deductCredits(token, isVisionRequest(contents) ? "gemini_vision" : "gemini_generate");
      if (!deduction.ok) {
        return res.status(deduction.status || 500).json({ error: deduction.error });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const maxRetries = 6;
      let attempt = 0;
      let lastError: any = null;
      
      // Cascade of models to try in case of 503/high demand/429/quota limits
      const modelsCascade = [
        model || "gemini-3.5-flash",
        "gemini-3.1-flash-lite",
        "gemini-3.1-pro-preview",
        "gemini-2.5-flash",
        "gemini-1.5-flash",
        "gemini-1.5-pro"
      ];
      // Filter out duplicates to keep the sequence clean
      const uniqueModels = Array.from(new Set(modelsCascade));

      while (attempt < maxRetries) {
        // Pick model based on current attempt, cycling through the cascade if needed
        const chosenModel = uniqueModels[attempt % uniqueModels.length];
        try {
          console.log(`Gemini API: Attempt ${attempt + 1} using model ${chosenModel}...`);
          const response = await ai.models.generateContent({
            model: chosenModel,
            contents,
            config
          });
          return res.json({ text: response.text });
        } catch (error: any) {
          attempt++;
          lastError = error;
          console.warn(`Gemini API attempt ${attempt} failed with model ${chosenModel}:`, error.message || error);

          const errorStr = (error.message || "").toLowerCase();
          const isTransient = error.status === 503 || 
                             error.status === 429 ||
                             errorStr.includes("503") || 
                             errorStr.includes("429") || 
                             errorStr.includes("high demand") || 
                             errorStr.includes("unavailable") || 
                             errorStr.includes("overloaded") ||
                             errorStr.includes("rate limit") ||
                             errorStr.includes("quota") ||
                             errorStr.includes("exhausted") ||
                             errorStr.includes("resource_exhausted");
          
          if (isTransient && attempt < maxRetries) {
            // Exponential backoff: 1.5s, 3s, 6s... + jitter
            const delay = Math.pow(2, attempt) * 1000 + Math.random() * 500;
            console.log(`Rate limit or transient error encountered with ${chosenModel}. Retrying next model in cascade in ${Math.round(delay)}ms...`);
            await new Promise(resolve => setTimeout(resolve, delay));
          } else if (!isTransient) {
            // If it's a non-transient error (e.g., bad request, invalid prompt structure), don't waste retries
            console.log("Non-transient error encountered. Stopping retries.");
            break;
          }
        }
      }

      // Every attempt failed — no content was delivered, so reverse the deduction.
      await refundCredits(token, deduction.transactionId, "Gemini generation failed");
      throw lastError || new Error("Failed to generate content after retries.");
    } catch (error: any) {
      // Dev-only mirror of worker/index.ts's handleGenerate — same fix applied there:
      // error.message can carry raw upstream response text, not something to hand
      // back to the client even in local dev.
      console.error("Gemini API proxy error:", error.message || error);
      res.status(500).json({ error: "Não foi possível gerar o conteúdo. Tenta novamente em instantes." });
    }
  });

  app.post("/api/chat", async (req, res) => {
    try {
      if (!supabaseAuth) {
        return res.status(500).json({ error: "Auth is not configured on the server." });
      }
      const authHeader = req.headers.authorization || "";
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
      if (!token) {
        return res.status(401).json({ error: "Missing authentication token." });
      }
      const { data: userData, error: userErr } = await supabaseAuth.auth.getUser(token);
      if (userErr || !userData?.user) {
        return res.status(401).json({ error: "Invalid or expired session." });
      }

      const rl = checkChatRateLimit(userData.user.id);
      if (!rl.allowed) {
        res.setHeader("Retry-After", String(rl.retryAfter));
        return res.status(429).json({
          error: "Chegaste ao limite de mensagens de IA por hora. Tenta novamente daqui a pouco.",
          retry_after: rl.retryAfter,
        });
      }

      if (await hasPendingCompliance(token)) {
        return res.status(423).json({ error: COMPLIANCE_LOCK_MESSAGE });
      }

      const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
      const apiToken = process.env.CLOUDFLARE_API_TOKEN;
      const gatewayId = process.env.AI_GATEWAY_ID;
      const gatewayToken = process.env.CF_AI_GATEWAY_TOKEN;
      if (!accountId || !apiToken) {
        return res.status(500).json({ error: "Cloudflare Workers AI is not configured on the server." });
      }

      const messages = sanitizeChatMessages(req.body?.messages);
      if (messages.length === 0) {
        return res.status(400).json({ error: "No messages provided." });
      }

      // --- AI credits: debit BEFORE calling the model ---
      const deduction = await deductCredits(token, "glm_chat");
      if (!deduction.ok) {
        return res.status(deduction.status || 500).json({ error: deduction.error });
      }

      const system =
        typeof req.body?.system === "string" && req.body.system.trim()
          ? req.body.system.slice(0, 8000)
          : DEFAULT_CHAT_SYSTEM_PROMPT;
      const url = gatewayId
        ? `https://gateway.ai.cloudflare.com/v1/${accountId}/${gatewayId}/compat/chat/completions`
        : `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/v1/chat/completions`;
      const glmModel = gatewayId ? `workers-ai/${GLM_MODEL}` : GLM_MODEL;

      const upstream = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiToken}`,
          "Content-Type": "application/json",
          ...(gatewayId && gatewayToken ? { "cf-aig-authorization": `Bearer ${gatewayToken}` } : {}),
        },
        body: JSON.stringify({
          model: glmModel,
          messages: [{ role: "system", content: system }, ...messages],
          stream: true,
          // GLM-4.7-Flash bills its internal reasoning pass against max_tokens, so a low
          // cap can exhaust the budget before any final content is emitted.
          max_tokens: typeof req.body?.max_tokens === "number" ? req.body.max_tokens : 3072,
          temperature: typeof req.body?.temperature === "number" ? req.body.temperature : 0.7,
        }),
      });

      if (!upstream.ok) {
        const errText = await upstream.text().catch(() => "");
        console.error("Workers AI error:", upstream.status, errText);
        await refundCredits(token, deduction.transactionId, "Workers AI upstream error");
        return res
          .status(502)
          .json({ error: "O assistente de IA está temporariamente indisponível. Tenta novamente em instantes." });
      }

      // Once the stream starts successfully it's billable — a mid-stream cutoff after this
      // point is a known, accepted simplification (same as the Worker).
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      if (upstream.body) {
        Readable.fromWeb(upstream.body as any).pipe(res);
      } else {
        res.end();
      }
    } catch (error: any) {
      console.error("Chat proxy error:", error);
      res.status(500).json({ error: "O assistente de IA está temporariamente indisponível. Tenta novamente em instantes." });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
