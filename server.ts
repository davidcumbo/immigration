import express from "express";
import path from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import { normalizeUserText, sanitizeAiContentsWithReport, sanitizeAiSystemInstruction, TEXT_LIMITS } from "./src/lib/textSecurity";
import { ATTACHMENT_REJECTED_MESSAGE, withServerSafetyRules } from "./worker/ai/safety";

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
const MAX_JSON_BYTES = "5mb"; // accommodates compressed vision inputs; uploads stay on R2
const MAX_CHAT_TOKENS = 4096;
const MAX_GENERATION_TOKENS = 8192;
const ALLOWED_GENERATION_MODELS = new Set([
  "gemini-3.5-flash", "gemini-3.1-flash-lite", "gemini-2.5-flash", "gemini-1.5-flash", "gemini-1.5-pro",
]);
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
    .map((m) => ({ role: m.role, content: normalizeUserText(String(m.content), CHAT_MAX_CHARS) }))
    .slice(-CHAT_MAX_MESSAGES);
}

// --- AI usage gating (mirrors worker/index.ts) --------------------------------------------
// consume_ai_usage() is self-scoped via auth.uid() in Postgres — we forward the caller's own
// bearer token, so no elevated key is involved. Usage is consumed BEFORE the model is called:
// plan session/week allowance first, then the pay-as-you-go credit wallet, then refusal — so an
// exhausted user never triggers real AI spend. See supabase/migrations/20260814120000_* and
// 20260814130000_* for the plan/session/week model this mirrors.
// The ledger's `feature` values (ai_usage_events.feature), by what they meter — the same as worker/ai/usage.ts.
const AI_FEATURE = { chat: "glm_chat", generate: "gemini_generate", vision: "gemini_vision" } as const;
type AIFeature = (typeof AI_FEATURE)[keyof typeof AI_FEATURE];

// Flat shape rather than a discriminated union: this project's tsconfig has strictNullChecks
// off, so union narrowing on a boolean literal doesn't apply here.
interface UsageResult {
  ok: boolean;
  usageEventId?: string;
  balance?: number;
  status?: number; // HTTP status for an error result
  usageStatus?: unknown; // ai_usage_state() snapshot for the client's usage banner
  error?: string;
  limit?: {
    type: "session" | "week" | "advanced" | "credits";
    resetsAt: string | null;
    planCode: string | null;
    planName: string | null;
    sessionLimit: number;
    weeklyLimit: number;
    weeklyAdvancedLimit: number;
    cost: number;
    balance: number;
  };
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
  // An unavailable or malformed authorization result must never unlock an account.
  const { ok, data } = await callUserRpc("has_pending_compliance", {}, token);
  if (!ok || typeof data !== "boolean") throw new Error("Compliance verification unavailable.");
  return data;
}

const COMPLIANCE_LOCK_MESSAGE =
  "Conta bloqueada: conclui a verificação exigida pela administração (foto ou localização) para continuar.";

const LIMIT_MESSAGES: Record<string, string> = {
  session: "Atingiste o limite de uso de IA da tua sessão atual (repõe daqui a algumas horas).",
  week: "Atingiste o limite semanal de uso de IA do teu plano.",
  advanced:
    "Atingiste o limite semanal de funcionalidades avançadas de IA (análise de documentos/fotos) do teu plano.",
  credits: "Atingiste o limite do teu plano e não tens créditos de IA suficientes para continuar.",
};

async function consumeUsage(token: string, feature: AIFeature): Promise<UsageResult> {
  const { ok, data } = await callUserRpc("consume_ai_usage", { p_feature: feature }, token);
  if (ok && data?.success) {
    return { ok: true, usageEventId: data.usage_event_id, balance: data.balance, usageStatus: data.status };
  }
  if (data?.code === "D0005") {
    let detail: Record<string, unknown> = {};
    try {
      detail = JSON.parse(data.details ?? "{}");
    } catch {
      // Malformed DETAIL is unexpected but not fatal — fall through with an empty object.
    }
    const limitType = (detail.limit_type as string) || "credits";
    return {
      ok: false,
      status: 429,
      error: `${LIMIT_MESSAGES[limitType] ?? LIMIT_MESSAGES.credits} Compra créditos extra ou faz upgrade do teu plano em "Créditos de IA" para continuares.`,
      limit: {
        type: limitType as "session" | "week" | "advanced" | "credits",
        resetsAt: (detail.resets_at as string) ?? null,
        planCode: (detail.plan_code as string) ?? null,
        planName: (detail.plan_name as string) ?? null,
        sessionLimit: Number(detail.session_limit ?? 0),
        weeklyLimit: Number(detail.weekly_limit ?? 0),
        weeklyAdvancedLimit: Number(detail.weekly_advanced_limit ?? 0),
        cost: Number(detail.cost ?? 0),
        balance: Number(detail.balance ?? 0),
      },
    };
  }
  if (data?.code === "42501") {
    return { ok: false, status: 401, error: "Sessão inválida ou expirada." };
  }
  console.error("consume_ai_usage failed:", data);
  return { ok: false, status: 500, error: "Não foi possível processar o uso de IA." };
}

// Reverses a SPECIFIC prior usage event by id. Best-effort — a refund failure must never mask
// the original AI-call error from the user.
async function refundUsage(token: string, usageEventId: string, reason: string): Promise<void> {
  try {
    const { ok, data } = await callUserRpc(
      "refund_ai_usage",
      { p_usage_event_id: usageEventId, p_reason: reason },
      token
    );
    if (!ok) console.error("refund_ai_usage failed:", data);
  } catch (error) {
    console.error("refund_ai_usage threw:", error);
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
  // Keep the integrated Vite + API development server on the address used by the
  // project's local preview links. PORT can still override this when necessary.
  const PORT = Number(process.env.PORT || 5173);

  // Baseline security headers (non-breaking; edge/CSP hardening handled by Cloudflare).
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    res.setHeader("X-DNS-Prefetch-Control", "off");
    next();
  });

  // The Worker enforces the same ceiling. Large documents must be uploaded to R2,
  // rather than being held in a Node process as base64 JSON.
  app.use(express.json({ limit: MAX_JSON_BYTES }));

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
      // Mirrors worker/index.ts's handleGenerate: a dropped attachment refuses the request
      // instead of letting the model answer from the prompt text alone.
      const { contents: safeContents, droppedAttachments } = sanitizeAiContentsWithReport(contents);
      if (droppedAttachments > 0) {
        return res.status(422).json({ error: ATTACHMENT_REJECTED_MESSAGE, code: "attachment_rejected" });
      }
      if (safeContents.length === 0) return res.status(400).json({ error: "No valid AI content provided." });
      if (model !== undefined && (typeof model !== "string" || !ALLOWED_GENERATION_MODELS.has(model))) {
        return res.status(400).json({ error: "Unsupported AI model." });
      }
      const apiKey = process.env.GEMINI_API_KEY;

      if (!apiKey) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not defined in the environment." });
      }

      // --- AI usage: consume plan allowance / credits BEFORE calling the generation model ---
      const usage = await consumeUsage(token, isVisionRequest(safeContents) ? AI_FEATURE.vision : AI_FEATURE.generate);
      if (!usage.ok) {
        if (usage.limit?.resetsAt) {
          const retryAfter = Math.max(1, Math.ceil((new Date(usage.limit.resetsAt).getTime() - Date.now()) / 1000));
          res.setHeader("Retry-After", String(retryAfter));
        }
        return res.status(usage.status || 500).json({ error: usage.error, limit: usage.limit });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const maxAttempts = 3;
      let attempt = 0;
      let lastError: any = null;
      
      // Cascade of models to try in case of 503/high demand/429/quota limits
      const modelsCascade = [
        model || "gemini-3.5-flash",
        "gemini-3.1-flash-lite",
        "gemini-2.5-flash",
        "gemini-1.5-flash",
        "gemini-1.5-pro"
      ];
      // Filter out duplicates to keep the sequence clean
      const uniqueModels = Array.from(new Set(modelsCascade)).slice(0, maxAttempts);

      while (attempt < uniqueModels.length) {
        // Each fallback model is attempted at most once.
        const chosenModel = uniqueModels[attempt];
        try {
          console.log(`Generation API: Attempt ${attempt + 1} using model ${chosenModel}...`);
          const response = await ai.models.generateContent({
            model: chosenModel,
            contents: safeContents,
          config: {
            ...(typeof config?.temperature === "number" && Number.isFinite(config.temperature)
              ? { temperature: Math.min(2, Math.max(0, config.temperature)) } : {}),
            ...(typeof config?.topP === "number" && Number.isFinite(config.topP)
              ? { topP: Math.min(1, Math.max(0, config.topP)) } : {}),
            ...(typeof config?.maxOutputTokens === "number" && Number.isFinite(config.maxOutputTokens)
              ? { maxOutputTokens: Math.min(MAX_GENERATION_TOKENS, Math.max(1, Math.trunc(config.maxOutputTokens))) } : { maxOutputTokens: MAX_GENERATION_TOKENS }),
            ...(config?.responseMimeType === "application/json" || config?.responseMimeType === "text/plain"
              ? { responseMimeType: config.responseMimeType } : {}),
            systemInstruction: withServerSafetyRules(sanitizeAiSystemInstruction(config?.systemInstruction)),
          }
          });
          return res.json({ text: response.text, usage: usage.usageStatus });
        } catch (error: any) {
          attempt++;
          lastError = error;
          console.warn(`Generation API attempt ${attempt} failed with model ${chosenModel}:`, error.message || error);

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
          
          if (isTransient && attempt < uniqueModels.length) {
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
      await refundUsage(token, usage.usageEventId!, "Generation failed");
      throw lastError || new Error("Failed to generate content after retries.");
    } catch (error: any) {
      // Dev-only mirror of worker/index.ts's handleGenerate — same fix applied there:
      // error.message can carry raw upstream response text, not something to hand
      // back to the client even in local dev.
      console.error("Generation API proxy error:", error.message || error);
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

      // --- AI usage: consume plan allowance / credits BEFORE calling the model ---
      const usage = await consumeUsage(token, AI_FEATURE.chat);
      if (!usage.ok) {
        if (usage.limit?.resetsAt) {
          const retryAfter = Math.max(1, Math.ceil((new Date(usage.limit.resetsAt).getTime() - Date.now()) / 1000));
          res.setHeader("Retry-After", String(retryAfter));
        }
        return res.status(usage.status || 500).json({ error: usage.error, limit: usage.limit });
      }

      const baseSystem =
        typeof req.body?.system === "string" && req.body.system.trim()
          ? normalizeUserText(req.body.system, TEXT_LIMITS.aiSystem)
          : DEFAULT_CHAT_SYSTEM_PROMPT;
      // Mirrors worker/index.ts's handleChat — see the comment there for why.
      const clientDateTime =
        typeof req.body?.clientDateTime === "string" ? normalizeUserText(req.body.clientDateTime, 100) : null;
      const clientTimeZone =
        typeof req.body?.clientTimeZone === "string" ? normalizeUserText(req.body.clientTimeZone, 100) : null;
      const dateContext = `\n\n[Current date and time (user's local time): ${clientDateTime ?? new Date().toISOString()}${
        clientTimeZone ? ` (timezone: ${clientTimeZone})` : ""
      }. Treat this as "now" and calculate relative dates from it.]`;
      const datedMessages = messages.map((message, index) =>
        index === messages.length - 1 && message.role === "user"
          ? { ...message, content: message.content + dateContext }
          : message
      );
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
          "x-session-affinity": `himmih-${userData.user.id}`,
        },
        body: JSON.stringify({
          model: glmModel,
          messages: [{ role: "system", content: withServerSafetyRules(baseSystem) }, ...datedMessages],
          stream: true,
          // GLM-4.7-Flash bills its internal reasoning pass against max_tokens, so a low
          // cap can exhaust the budget before any final content is emitted.
          max_tokens: typeof req.body?.max_tokens === "number" && Number.isFinite(req.body.max_tokens)
            ? Math.min(MAX_CHAT_TOKENS, Math.max(1, Math.trunc(req.body.max_tokens))) : 3072,
          temperature: typeof req.body?.temperature === "number" && Number.isFinite(req.body.temperature)
            ? Math.min(2, Math.max(0, req.body.temperature)) : 0.7,
          ...(req.body?.reasoning_effort === "low" || req.body?.reasoning_effort === "medium" || req.body?.reasoning_effort === "high"
            ? { reasoning_effort: req.body.reasoning_effort }
            : {}),
        }),
      });

      if (!upstream.ok) {
        const errText = await upstream.text().catch(() => "");
        console.error("Workers AI error:", upstream.status, errText);
        await refundUsage(token, usage.usageEventId!, "Workers AI upstream error");
        return res
          .status(502)
          .json({ error: "O assistente de IA está temporariamente indisponível. Tenta novamente em instantes." });
      }

      // Once the stream starts successfully it's billable — a mid-stream cutoff after this
      // point is a known, accepted simplification (same as the Worker). The usage snapshot
      // rides along as a header (mirrors the Worker's X-AI-Usage-Status), never inside the SSE
      // body, so the client can refresh its usage banner without a second round trip.
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      try {
        res.setHeader("X-AI-Usage-Status", Buffer.from(encodeURIComponent(JSON.stringify(usage.usageStatus))).toString("base64"));
      } catch {
        // Non-fatal — the client falls back to polling the usage status RPC directly.
      }
      if (upstream.body) {
        // Same reasoning as the Worker proxy below: a reader who closes the tab mid-answer
        // aborts this stream, and an unhandled 'error' on the Readable would kill the
        // process rather than just ending one response.
        try {
          await pipeline(Readable.fromWeb(upstream.body as any), res);
        } catch (streamError: any) {
          if (streamError?.code !== "ERR_STREAM_PREMATURE_CLOSE") {
            console.warn("Chat stream ended early:", streamError?.message || streamError);
          }
        }
      } else {
        res.end();
      }
    } catch (error: any) {
      console.error("Chat proxy error:", error);
      if (res.headersSent) {
        res.end();
      } else {
        res.status(500).json({ error: "O assistente de IA está temporariamente indisponível. Tenta novamente em instantes." });
      }
    }
  });

  // --- Worker-owned routes ----------------------------------------------------------------
  // Everything below is served in production by the Cloudflare Worker (worker/index.ts) and
  // needs bindings this Node process does not have: the R2 bucket holding Shorts media and
  // uploads, and SIGNING_SECRET for the playback-token HMAC. Reimplementing them here is not
  // possible; leaving them unrouted is what made Shorts unplayable in local development.
  //
  // Unrouted, they fell through to Vite's SPA middleware, so `/shorts-media/...` answered
  // 200 text/html (the app shell) and `/api/shorts/playback-token` answered 404. The client
  // read that as "no token", and a Short with no token renders as a silent black rectangle.
  //
  // So they are forwarded to a deployed origin instead. It defaults to the production Pages
  // project, which reaches the Worker over its Service Binding — the same path a real
  // browser takes. `DEV_WORKER_ORIGIN` points it at a local `npm run cf:dev` (wrangler dev,
  // usually http://127.0.0.1:8787) when the Worker itself is what is being changed.
  //
  // Deliberately NOT proxied: /api/generate and /api/chat (implemented above, against this
  // machine's own keys) and /api/credits/* (Stripe — a local session must never reach live
  // checkout or webhook handling).
  const WORKER_ORIGIN = (process.env.DEV_WORKER_ORIGIN || "https://immitrip.com").replace(/\/$/, "");
  const PROXIED_PREFIXES = [
    "/api/shorts/",
    "/shorts-media/",
    "/media/",
    "/private/",
    "/api/public/",
    "/api/reference/",
    "/api/home/",
    // The write surface. These were missing, and the failure was silent in the worst way:
    // unrouted, they fell through to Vite's SPA middleware, so a POST to
    // /api/social/short-like answered 200 with the app shell (or 404), the client's JSON
    // parse failed, and the optimistic update rolled back. Liking, saving, following and
    // commenting therefore appeared to do nothing at all in local development — the count
    // ticked up for one frame and snapped back. Same root cause as the Shorts media
    // routes above, same fix.
    "/api/social/",
    "/api/feed/",
    "/api/profile/",
    "/api/stories/",
    "/api/assets/",
    // Auth gateway: without this, POST /api/auth/* falls through to Vite and the form shows
    // "Sign-in is temporarily unavailable". Needs DEV_WORKER_ORIGIN (local wrangler) — proxying
    // to production hits Cloudflare's bot challenge from Node.
    "/api/auth/",
  ];
  const PROXIED_EXACT = new Set(["/api/upload", "/api/sign", "/api/delete"]);

  app.use(async (req, res, next) => {
    const path = req.path;
    const shouldProxy =
      PROXIED_EXACT.has(path) || PROXIED_PREFIXES.some((prefix) => path.startsWith(prefix));
    if (!shouldProxy) return next();

    try {
      const headers = new Headers();
      // Only the headers the Worker actually reads. Forwarding the browser's Host/Origin
      // wholesale would make the upstream see requests for 127.0.0.1.
      for (const name of ["authorization", "content-type", "range", "if-none-match", "accept", "origin"]) {
        const value = req.headers[name];
        if (typeof value === "string") headers.set(name, value);
      }

      // express.json() already consumed and parsed any JSON body, so it is re-serialized
      // here. Everything else (video parts, poster bytes) is still an unread stream.
      const hasParsedJsonBody =
        req.body !== undefined && req.headers["content-type"]?.includes("application/json");
      const body =
        req.method === "GET" || req.method === "HEAD"
          ? undefined
          : hasParsedJsonBody
            ? JSON.stringify(req.body)
            : (Readable.toWeb(req) as unknown as ReadableStream);

      const upstream = await fetch(`${WORKER_ORIGIN}${req.originalUrl}`, {
        method: req.method,
        headers,
        body,
        // Required by undici whenever the body is a stream rather than a buffer.
        ...(body && typeof body !== "string" ? { duplex: "half" } : {}),
        redirect: "manual",
      } as RequestInit);

      res.status(upstream.status);
      upstream.headers.forEach((value, name) => {
        // Hop-by-hop headers describe the upstream connection, not this one.
        if (["content-encoding", "content-length", "transfer-encoding", "connection"].includes(name)) {
          return;
        }
        res.setHeader(name, value);
      });
      if (upstream.body) {
        // `pipeline`, not `.pipe`: a proxied Short is a long range request that the browser
        // CANCELS on every swipe to the next video. That cancellation terminates the upstream
        // fetch, whose stream then emits 'error' — and an unhandled 'error' on a Readable is
        // fatal to the whole Node process. `.pipe` attaches no error handler, so a single
        // swipe could take this entire dev server down with `TypeError: terminated`, which
        // then looks like "Shorts are broken" for everything that follows. pipeline()
        // propagates failure both ways, destroys both halves, and rejects instead.
        try {
          await pipeline(Readable.fromWeb(upstream.body as any), res);
        } catch (streamError: any) {
          // Nothing to answer with: the headers went out long ago and both halves are
          // already destroyed. A cancelled media request is normal traffic here, not a
          // fault, so it is a log line rather than an error path.
          if (streamError?.code !== "ERR_STREAM_PREMATURE_CLOSE") {
            console.warn(
              `Worker proxy stream ended early (${req.originalUrl}):`,
              streamError?.message || streamError,
            );
          }
        }
      } else {
        res.end();
      }
    } catch (error: any) {
      console.error(`Worker proxy error (${req.method} ${req.originalUrl}):`, error?.message || error);
      // Once the response has started there is no status left to set; writing one throws
      // ERR_HTTP_HEADERS_SENT and turns a handled failure back into a crash.
      if (res.headersSent) {
        res.end();
      } else {
        res.status(502).json({ error: "O serviço de media está indisponível em desenvolvimento." });
      }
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

  // Last-resort backstop, deliberately dev-only reasoning: this process exists to keep a
  // local session alive while the app is being used, and the default behaviour for an
  // unhandled 'error' event or rejection is to exit — which took the whole server down
  // mid-Shorts-session more than once (see the pipeline() note in the Worker proxy above).
  // The real causes are fixed at their source; this only stops an unforeseen one from
  // ending the session, and it logs loudly rather than silently swallowing. It is NOT a
  // pattern to copy into worker/index.ts, where a crash is Cloudflare's to handle.
  process.on("uncaughtException", (error) => {
    console.error("[dev-server] uncaught exception (kept alive):", error);
  });
  process.on("unhandledRejection", (reason) => {
    console.error("[dev-server] unhandled rejection (kept alive):", reason);
  });
}

startServer();
