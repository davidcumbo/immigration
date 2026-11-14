/**
 * Chat-completions compatible proxy for apps/ai simple replies.
 * Auth: Bearer AI_RUNTIME_SHARED_SECRET. Uses the same Workers AI / AI Gateway
 * credentials as the journey chats — the container never holds those tokens.
 */
import { timingSafeEqual } from "../sso/core";

export interface AssistantModelProxyEnv {
  AI_RUNTIME_SHARED_SECRET?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_API_TOKEN?: string;
  AI_GATEWAY_ID?: string;
  CF_AI_GATEWAY_TOKEN?: string;
}

const DEFAULT_MODEL = "@cf/meta/llama-3.2-3b-instruct";
const MAX_TOKENS_CAP = 256;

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

/** POST /api/internal/panfilo/assistant-chat — streamed chat completions for the AI runtime. */
export async function handleAssistantModelProxy(
  request: Request,
  env: AssistantModelProxyEnv,
): Promise<Response> {
  const secret = env.AI_RUNTIME_SHARED_SECRET?.trim() || "";
  const token = bearer(request);
  if (!secret || !token || secret.length !== token.length || !timingSafeEqual(secret, token)) {
    return json(401, { error: "unauthorized" });
  }
  const account = env.CLOUDFLARE_ACCOUNT_ID?.trim() || "";
  const apiToken = env.CLOUDFLARE_API_TOKEN?.trim() || "";
  if (!account || !apiToken) return json(503, { error: "model_unavailable" });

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
  const requested = typeof body.model === "string" ? body.model.trim() : "";
  const modelId = requested.startsWith("@cf/") || requested.startsWith("workers-ai/")
    ? requested.replace(/^workers-ai\//, "")
    : DEFAULT_MODEL;
  const maxTokens = Math.min(
    MAX_TOKENS_CAP,
    Math.max(16, typeof body.max_tokens === "number" && Number.isFinite(body.max_tokens)
      ? Math.floor(body.max_tokens)
      : 180),
  );
  const temperature = typeof body.temperature === "number" && Number.isFinite(body.temperature)
    ? Math.min(1, Math.max(0, body.temperature))
    : 0.2;
  const stream = body.stream !== false;

  const useGateway = !!(env.AI_GATEWAY_ID && env.CF_AI_GATEWAY_TOKEN);
  const url = useGateway
    ? `https://gateway.ai.cloudflare.com/v1/${account}/${env.AI_GATEWAY_ID}/compat/chat/completions`
    : `https://api.cloudflare.com/client/v4/accounts/${account}/ai/v1/chat/completions`;
  const model = useGateway ? `workers-ai/${modelId}` : modelId;

  const upstream = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiToken}`,
      "Content-Type": "application/json",
      ...(useGateway
        ? {
            "cf-aig-authorization": `Bearer ${env.CF_AI_GATEWAY_TOKEN}`,
            "cf-aig-collect-log-payload": "false",
            "cf-aig-skip-cache": "true",
          }
        : {}),
    },
    body: JSON.stringify({
      model,
      messages,
      stream,
      temperature,
      max_tokens: maxTokens,
    }),
  });

  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => "");
    return json(upstream.status >= 500 ? 503 : 502, {
      error: "upstream_model_failed",
      status: upstream.status,
      detail: detail.slice(0, 240),
    });
  }
  return new Response(upstream.body, {
    status: upstream.status,
    headers: {
      "content-type": upstream.headers.get("content-type") || "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}
