/**
 * immigration-ai — Cloudflare Worker + Container front door for apps/ai (FastAPI).
 *
 * Proxies traffic into the container running uvicorn on port 8081.
 * LangGraph / OCR / LLM work stays inside the container — never in this Worker.
 */

import { Container, getContainer } from "@cloudflare/containers";
import { databaseUrlShape } from "./databaseUrlShape";

interface Env {
  PANFILO_AI_RUNTIME: DurableObjectNamespace;
  /** Service binding to the main immigration Worker (Workers AI model proxy). */
  IMMIGRATION?: Fetcher;
  MEDIA?: R2Bucket;
  AI_RUNTIME_SHARED_SECRET?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  OTEL_SERVICE_NAME?: string;
  PII_CAPTURE_ENABLED?: string;
  GOVERNMENT_SEARCH_ADAPTER?: string;
  DOCUMENT_BYTES_BASE_URL?: string;
  DATABASE_URL?: string;
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
  ASSISTANT_MODEL_URL?: string;
  ASSISTANT_MODEL_TOKEN?: string;
  ASSISTANT_MODEL_NAME?: string;
  PANFILO_ROLL_HINT?: string;
}

const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

/**
 * Fail-closed (Fase 0, C-4): a missing shared secret refuses every caller.
 * The old code returned null (= authorised) when AI_RUNTIME_SHARED_SECRET
 * was unset, so a deploy without the secret left the front door — including
 * the R2 document-bytes read — open to anyone.
 */
function requireSharedSecret(request: Request, env: Env): Response | null {
  if (!env.AI_RUNTIME_SHARED_SECRET) {
    return Response.json({ error: "shared_secret_unconfigured" }, { status: 401 });
  }
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (token !== env.AI_RUNTIME_SHARED_SECRET) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  return null;
}

/** The model proxy only forwards a bounded chat-completions body. */
const ASSISTANT_CHAT_MAX_TOKENS = 2048;
const ASSISTANT_CHAT_MAX_MESSAGES = 32;
const ASSISTANT_CHAT_MAX_CONTENT_CHARS = 8000;

function assistantChatBodyError(body: unknown): string | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return "invalid_body";
  const b = body as Record<string, unknown>;
  const messages = b.messages;
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > ASSISTANT_CHAT_MAX_MESSAGES) {
    return "invalid_messages";
  }
  for (const m of messages) {
    if (!m || typeof m !== "object") return "invalid_message";
    const mm = m as Record<string, unknown>;
    if (typeof mm.role !== "string" || typeof mm.content !== "string") return "invalid_message";
    if (mm.content.length > ASSISTANT_CHAT_MAX_CONTENT_CHARS) return "message_too_large";
  }
  if (
    b.max_tokens !== undefined
    && (typeof b.max_tokens !== "number" || !Number.isInteger(b.max_tokens) || b.max_tokens < 1 || b.max_tokens > ASSISTANT_CHAT_MAX_TOKENS)
  ) {
    return "invalid_max_tokens";
  }
  if (b.model !== undefined && (typeof b.model !== "string" || !b.model || b.model.length > 128)) {
    return "invalid_model";
  }
  return null;
}

async function serveDocumentBytes(request: Request, env: Env): Promise<Response> {
  const denied = requireSharedSecret(request, env);
  if (denied) return denied;
  if (!env.MEDIA) {
    return Response.json({ error: "media_binding_missing" }, { status: 503 });
  }
  const url = new URL(request.url);
  const key = (url.searchParams.get("key") || "").trim();
  if (!key || key.includes("..") || key.startsWith("/")) {
    return Response.json({ error: "invalid_key" }, { status: 400 });
  }
  const object = await env.MEDIA.get(key);
  if (!object) {
    return Response.json({ error: "not_found" }, { status: 404 });
  }
  if (typeof object.size === "number" && object.size > MAX_DOCUMENT_BYTES) {
    return Response.json({ error: "too_large" }, { status: 413 });
  }
  const headers = new Headers();
  headers.set("cache-control", "private, no-store");
  if (object.httpMetadata?.contentType) {
    headers.set("content-type", object.httpMetadata.contentType);
  } else {
    headers.set("content-type", "application/octet-stream");
  }
  return new Response(object.body, { status: 200, headers });
}

export class PanfiloAiRuntime extends Container<Env> {
  defaultPort = 8081;
  // Keep the process warm: cold starts were flipping /healthz to
  // langgraph_postgres_unavailable until the shared checkpointer pool reopened.
  sleepAfter = "6h";
  // Container needs outbound HTTPS for Supabase REST adapters + document-bytes self-call.
  enableInternet = true;

  override envVars = {
    SUPABASE_URL: this.env.SUPABASE_URL || "",
    SUPABASE_SERVICE_ROLE_KEY: this.env.SUPABASE_SERVICE_ROLE_KEY || "",
    AI_RUNTIME_SHARED_SECRET: this.env.AI_RUNTIME_SHARED_SECRET || "",
    OTEL_SERVICE_NAME: this.env.OTEL_SERVICE_NAME || "immitrip-ai",
    PII_CAPTURE_ENABLED: this.env.PII_CAPTURE_ENABLED || "false",
    GOVERNMENT_SEARCH_ADAPTER: this.env.GOVERNMENT_SEARCH_ADAPTER || "disabled",
    DOCUMENT_BYTES_BASE_URL:
      this.env.DOCUMENT_BYTES_BASE_URL || "https://immigration-ai.edximmigration7.workers.dev",
    DATABASE_URL: this.env.DATABASE_URL || "",
    UPSTASH_REDIS_REST_URL: this.env.UPSTASH_REDIS_REST_URL || "",
    UPSTASH_REDIS_REST_TOKEN: this.env.UPSTASH_REDIS_REST_TOKEN || "",
    // The project database allows about 60 connections for the whole platform.
    // Three containers must not take the pool. Memory still holds a turn when this URL is empty.
    POOL_SIZE: "2",
    MAX_OVERFLOW: "1",
    // Always point at this Worker's proxy (workers.dev). Never immitrip.com — WAF challenges it.
    ASSISTANT_MODEL_URL:
      this.env.ASSISTANT_MODEL_URL
      || "https://immigration-ai.edximmigration7.workers.dev/v1/internal/assistant-chat",
    // Must be the same shared secret the proxy checks (Bearer).
    ASSISTANT_MODEL_TOKEN: this.env.AI_RUNTIME_SHARED_SECRET || this.env.ASSISTANT_MODEL_TOKEN || "",
    // Primary of the journey stack; proxy falls through the same chain as /api/ai/turn.
    ASSISTANT_MODEL_NAME: this.env.ASSISTANT_MODEL_NAME || "claude-haiku-5-5",
    // Bump (wrangler vars.PANFILO_ROLL_HINT) to force a fresh container process.
    PANFILO_ROLL_HINT: this.env.PANFILO_ROLL_HINT || "",
  };
}

async function pingPrimary(env: Env): Promise<void> {
  const container = getContainer(env.PANFILO_AI_RUNTIME, "panfilo-ai-primary");
  await container.fetch("https://immigration-ai.internal/healthz", { method: "GET" });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/" && request.method === "GET") {
      return Response.json({
        service: "immigration-ai",
        runtime: "container",
        health: "/healthz",
      });
    }

    if (url.pathname === "/v1/internal/document-bytes" && request.method === "GET") {
      return serveDocumentBytes(request, env);
    }
    // Booleans only — confirms the model proxy wiring without leaking secrets.
    if (url.pathname === "/v1/internal/assistant-config" && request.method === "GET") {
      return Response.json({
        immigration_bound: !!env.IMMIGRATION,
        shared_secret_set: !!(env.AI_RUNTIME_SHARED_SECRET && env.AI_RUNTIME_SHARED_SECRET.length > 8),
        model_name: env.ASSISTANT_MODEL_NAME || "claude-haiku-5-5",
        model_url:
          env.ASSISTANT_MODEL_URL
          || "https://immigration-ai.edximmigration7.workers.dev/v1/internal/assistant-chat",
      });
    }
    // One authenticated model call; returns status only (no model text).
    if (url.pathname === "/v1/internal/assistant-smoke" && request.method === "GET") {
      if (!env.IMMIGRATION || !env.AI_RUNTIME_SHARED_SECRET) {
        return Response.json({ ok: false, reason: "unbound" }, { status: 503 });
      }
      const res = await env.IMMIGRATION.fetch(
        new Request("https://immigration.internal/api/internal/panfilo/assistant-chat", {
          method: "POST",
          headers: {
            authorization: `Bearer ${env.AI_RUNTIME_SHARED_SECRET}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: env.ASSISTANT_MODEL_NAME || "claude-haiku-5-5",
            stream: true,
            max_tokens: 24,
            messages: [
              { role: "system", content: "Reply with one short word only." },
              { role: "user", content: "ping" },
            ],
          }),
        }),
      );
      const preview = (await res.text().catch(() => "")).slice(0, 80);
      return Response.json({
        ok: res.ok,
        status: res.status,
        has_sse: preview.includes("data:"),
        preview_kind: preview.startsWith("{") ? "json" : preview.startsWith("data:") ? "sse" : "other",
      });
    }
    // Container → this Worker → immigration service binding → Workers AI (SSE chat completions).
    // Fail-closed (C-4): the proxy checks the shared secret itself and only
    // forwards a bounded chat-completions body with its own Authorization.
    // It used to forward the caller's headers and body unchecked, so any
    // authenticated caller could shape the model call (model, max_tokens,
    // messages) at will.
    if (url.pathname === "/v1/internal/assistant-chat" && request.method === "POST") {
      if (!env.IMMIGRATION) {
        return Response.json({ error: "immigration_binding_missing" }, { status: 503 });
      }
      const denied = requireSharedSecret(request, env);
      if (denied) return denied;
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return Response.json({ error: "invalid_json" }, { status: 400 });
      }
      const bodyError = assistantChatBodyError(body);
      if (bodyError) {
        return Response.json({ error: bodyError }, { status: 400 });
      }
      return env.IMMIGRATION.fetch(
        new Request("https://immigration.internal/api/internal/panfilo/assistant-chat", {
          method: "POST",
          headers: {
            authorization: `Bearer ${env.AI_RUNTIME_SHARED_SECRET}`,
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
          signal: request.signal,
        }),
      );
    }

    // Fail-closed (C-4): every /v1/ path to the container requires the shared
    // secret, including when it is not configured at all.
    if (url.pathname.startsWith("/v1/")) {
      const denied = requireSharedSecret(request, env);
      if (denied) return denied;
    }

    const container = getContainer(env.PANFILO_AI_RUNTIME, "panfilo-ai-primary");
    const upstream = await container.fetch(request);

    // Annotate public healthz with a redacted DSN shape so we can see why the
    // checkpointer is down without reading the secret. Body shape stays JSON.
    if (url.pathname === "/healthz" && request.method === "GET") {
      const database = databaseUrlShape(env.DATABASE_URL);
      try {
        const body = (await upstream.json()) as Record<string, unknown>;
        return Response.json(
          { ...body, database },
          { status: upstream.status, headers: { "cache-control": "no-store" } },
        );
      } catch {
        return new Response(upstream.body, upstream);
      }
    }

    return upstream;
  },

  /** Keep the primary container awake so the shared Postgres checkpointer stays open. */
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      (async () => {
        await pingPrimary(env);
        // Smoke the model proxy with the shared secret (no prompt content logged).
        if (!env.IMMIGRATION || !env.AI_RUNTIME_SHARED_SECRET) {
          console.log(JSON.stringify({ msg: "panfilo_ai_model_proxy_skip", immigration: !!env.IMMIGRATION, secret: !!env.AI_RUNTIME_SHARED_SECRET }));
          return;
        }
        const res = await env.IMMIGRATION.fetch(
          new Request("https://immigration.internal/api/internal/panfilo/assistant-chat", {
            method: "POST",
            headers: {
              authorization: `Bearer ${env.AI_RUNTIME_SHARED_SECRET}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              model: env.ASSISTANT_MODEL_NAME || "claude-haiku-5-5",
              stream: true,
              max_tokens: 24,
              messages: [
                { role: "system", content: "Reply with one short word only." },
                { role: "user", content: "ping" },
              ],
            }),
          }),
        );
        console.log(JSON.stringify({ msg: "panfilo_ai_model_proxy_smoke", status: res.status, ok: res.ok }));
      })().catch((err) => {
        console.log(JSON.stringify({ msg: "panfilo_ai_keepwarm_failed", error: String(err).slice(0, 120) }));
      }),
    );
  },
};
