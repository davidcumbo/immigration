/**
 * Chat-completions proxy for apps/ai simple replies.
 * Auth: Bearer AI_RUNTIME_SHARED_SECRET.
 * Models: same journey stack as /api/ai/turn (premium → GLM-5.3 → GLM-4.7 →
 * second-tier → third-tier → GLM direct) — not a separate fast-tier path.
 */
import { timingSafeEqual } from "../sso/core";
import { PREMIUM_CHAT_MODEL } from "../ai/premiumChat";

export interface AssistantModelProxyEnv {
  AI_RUNTIME_SHARED_SECRET?: string;
  ANTHROPIC_API_KEY?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
  AI_GATEWAY_ID?: string;
  CF_AI_GATEWAY_TOKEN?: string;
  OPENAI_API_KEY?: string;
}

/** Same shape as runJourneyModelChain — injected so this module stays free of index.ts. */
export type AssistantJourneyChain = (
  conversation: Array<{ role: string; content: string }>,
  opts: { maxTokens: number; temperature: number; signal?: AbortSignal },
) => Promise<{ upstream: Response | null; modelId: string; stage: string }>;

/** Primary name advertised to apps/ai; the chain still falls through exactly as journey. */
export const ASSISTANT_STACK_PRIMARY = PREMIUM_CHAT_MODEL; // claude-haiku-5-5

const MAX_TOKENS_CAP = 1536;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function bearer(request: Request): string {
  const header = request.headers.get("authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

function asMessages(raw: unknown): Array<{ role: string; content: string }> | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 12) return null;
  const out: Array<{ role: string; content: string }> = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") return null;
    const role = (row as { role?: unknown }).role;
    const content = (row as { content?: unknown }).content;
    if (role !== "system" && role !== "user" && role !== "assistant") return null;
    if (typeof content !== "string" || !content.trim() || content.length > 4000) return null;
    out.push({ role, content: content.slice(0, 4000) });
  }
  return out;
}

export interface AssistantModelProxyDeps {
  /** Exact journey chat stack (/api/ai/turn). Required. */
  runJourneyChain: AssistantJourneyChain;
}

/** POST /api/internal/panfilo/assistant-chat — streamed chat completions for the AI runtime. */
export async function handleAssistantModelProxy(
  request: Request,
  env: AssistantModelProxyEnv,
  deps: AssistantModelProxyDeps,
): Promise<Response> {
  const secret = env.AI_RUNTIME_SHARED_SECRET?.trim() || "";
  const token = bearer(request);
  if (!secret || !token || secret.length !== token.length || !timingSafeEqual(secret, token)) {
    return json(401, { error: "unauthorized" });
  }

  let body: {
    model?: unknown;
    messages?: unknown;
    stream?: unknown;
    max_tokens?: unknown;
    temperature?: unknown;
  };
  try {
    body = await request.json() as typeof body;
  } catch {
    return json(400, { error: "invalid_body" });
  }
  const messages = asMessages(body.messages);
  if (!messages) return json(400, { error: "invalid_messages" });

  const maxTokens = Math.min(
    MAX_TOKENS_CAP,
    Math.max(16, typeof body.max_tokens === "number" && Number.isFinite(body.max_tokens)
      ? Math.floor(body.max_tokens)
      : 512),
  );
  const temperature = typeof body.temperature === "number" && Number.isFinite(body.temperature)
    ? Math.min(1, Math.max(0, body.temperature))
    : 0.7;

  const { upstream, modelId, stage } = await deps.runJourneyChain(messages, {
    maxTokens,
    temperature,
    signal: request.signal,
  });

  if (!upstream || !upstream.ok || !upstream.body) {
    return json(upstream?.status && upstream.status >= 400 && upstream.status < 500 ? 502 : 503, {
      error: "upstream_model_failed",
      status: upstream?.status ?? 0,
      stage,
      model: modelId,
    });
  }

  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "content-type": upstream.headers.get("content-type") || "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      "x-himmih-model": modelId,
      "x-himmih-model-stage": stage,
    },
  });
}
