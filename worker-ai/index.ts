/**
 * immigration-ai — Cloudflare Worker + Container front door for apps/ai (FastAPI).
 *
 * Proxies traffic into the container running uvicorn on port 8081.
 * LangGraph / OCR / LLM work stays inside the container — never in this Worker.
 */

import { Container, getContainer } from "@cloudflare/containers";

interface Env {
  PANFILO_AI_RUNTIME: DurableObjectNamespace;
  AI_RUNTIME_SHARED_SECRET?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  OTEL_SERVICE_NAME?: string;
  PII_CAPTURE_ENABLED?: string;
  GOVERNMENT_SEARCH_ADAPTER?: string;
}

export class PanfiloAiRuntime extends Container<Env> {
  defaultPort = 8081;
  sleepAfter = "15m";
  // Container needs outbound HTTPS for Supabase REST adapters.
  enableInternet = true;

  override envVars = {
    SUPABASE_URL: this.env.SUPABASE_URL || "",
    SUPABASE_SERVICE_ROLE_KEY: this.env.SUPABASE_SERVICE_ROLE_KEY || "",
    AI_RUNTIME_SHARED_SECRET: this.env.AI_RUNTIME_SHARED_SECRET || "",
    OTEL_SERVICE_NAME: this.env.OTEL_SERVICE_NAME || "immitrip-ai",
    PII_CAPTURE_ENABLED: this.env.PII_CAPTURE_ENABLED || "false",
    GOVERNMENT_SEARCH_ADAPTER: this.env.GOVERNMENT_SEARCH_ADAPTER || "disabled",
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

    if (env.AI_RUNTIME_SHARED_SECRET && url.pathname.startsWith("/v1/")) {
      const auth = request.headers.get("authorization") || "";
      const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
      if (token !== env.AI_RUNTIME_SHARED_SECRET) {
        return Response.json({ error: "unauthorized" }, { status: 401 });
      }
    }

    const container = getContainer(env.PANFILO_AI_RUNTIME, "panfilo-ai-primary");
    return container.fetch(request);
  },
};
