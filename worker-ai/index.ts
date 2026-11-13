/**
 * immigration-ai — Cloudflare Worker + Container front door for apps/ai (FastAPI).
 *
 * Proxies traffic into the container running uvicorn on port 8081.
 * LangGraph / OCR / LLM work stays inside the container — never in this Worker.
 */

import { Container, getContainer } from "@cloudflare/containers";

interface Env {
  PANFILO_AI_RUNTIME: DurableObjectNamespace;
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
}

const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;

function requireSharedSecret(request: Request, env: Env): Response | null {
  if (!env.AI_RUNTIME_SHARED_SECRET) return null;
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (token !== env.AI_RUNTIME_SHARED_SECRET) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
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
  sleepAfter = "15m";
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
    // Empty until a model secret is set. A simple question then stays on the tool graph.
    ASSISTANT_MODEL_URL: this.env.ASSISTANT_MODEL_URL || "",
    ASSISTANT_MODEL_TOKEN: this.env.ASSISTANT_MODEL_TOKEN || "",
    ASSISTANT_MODEL_NAME: this.env.ASSISTANT_MODEL_NAME || "",
  };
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

    if (env.AI_RUNTIME_SHARED_SECRET && url.pathname.startsWith("/v1/")) {
      const denied = requireSharedSecret(request, env);
      if (denied) return denied;
    }

    const container = getContainer(env.PANFILO_AI_RUNTIME, "panfilo-ai-primary");
    return container.fetch(request);
  },
};
