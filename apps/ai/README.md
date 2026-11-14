# ImmiTrip AI Runtime (`apps/ai`)

Dedicated FastAPI + LangGraph service for **Panfilo Trip Agent** and **Business Agent**.

Does **not** run inside Cloudflare Workers. The edge validates auth, rate-limits, and enqueues work; this service consumes queues and persists checkpoints in Supabase Postgres via `AsyncPostgresSaver`.

See:

- [`docs/adr/001-panfilo-agent-architecture.md`](../../docs/adr/001-panfilo-agent-architecture.md)
- [`docs/panfilo-agents.md`](../../docs/panfilo-agents.md)

## Local setup (MVP)

```bash
cd apps/ai
python -m venv .venv
# Windows: .venv\Scripts\activate
source .venv/bin/activate
pip install -e ".[dev]"
# Optional LangGraph + Postgres checkpointer:
# pip install -e ".[dev,langgraph]"
cp .env.example .env   # fill DATABASE_URL (pooler), SUPABASE_*, AI_RUNTIME_SHARED_SECRET
uvicorn app.main:app --reload --port 8081
```

Health: `GET /healthz` (reports whether approvals/regulations adapters are Supabase-backed).

## Production hosting (preferred order)

1. **Cloudflare Containers** (same account as Workers):
   - Day-to-day deploy uses the Cloudflare managed registry image (no local Docker): `npm run cf:deploy:ai`.
   - Rebuild from `apps/ai/Dockerfile` only when the image must change (Workers Builds or CI with Docker), then pin the new digest in `wrangler.ai.jsonc`.
   - Secrets: `npx wrangler secret put AI_RUNTIME_SHARED_SECRET --config wrangler.ai.jsonc`
   - Secrets: `npx wrangler secret put SUPABASE_SERVICE_ROLE_KEY --config wrangler.ai.jsonc`
   - Production: `services` binding `AI_RUNTIME` → `immigration-ai` in `wrangler.panfilo.jsonc` (do not rely on Worker→workers.dev fetch; same-zone is blocked)
   - Local fallback only: `AI_RUNTIME_URL` in `wrangler.panfilo.jsonc` vars
   - Then `npm run cf:deploy:panfilo`
2. **Fly.io** fallback: see `apps/ai/fly.toml` (`flyctl auth login` then `flyctl deploy`).

## Docker (production-shaped local / Fly / Cloud Run)

```bash
cd apps/ai
docker build -t immitrip-ai .
docker run --rm -p 8081:8081 \
  -e AI_RUNTIME_SHARED_SECRET=dev-secret \
  -e SUPABASE_URL=https://YOUR.supabase.co \
  -e SUPABASE_SERVICE_ROLE_KEY=... \
  immitrip-ai
```

Health: `GET /healthz`. Internal routes expect `Authorization: Bearer $AI_RUNTIME_SHARED_SECRET` when that secret is set.

## Cloudflare queue wiring

1. Queues (already creatable via wrangler):
   - `panfilo-ai-chat-realtime`
   - `panfilo-ai-chat-realtime-dlq`
2. Main Worker producer binding: `PANFILO_AI_CHAT_QUEUE` in `wrangler.worker.jsonc`.
3. Consumer Worker: `npx wrangler deploy --config wrangler.panfilo.jsonc`
4. Set consumer secrets/vars after the runtime URL is live:
   - `npx wrangler secret put AI_RUNTIME_SHARED_SECRET --config wrangler.panfilo.jsonc`
   - ensure `services` → `AI_RUNTIME` → `immigration-ai` is bound on `immigration-panfilo` and `immigration`
5. Edge flag: `PANFILO_CASE_AGENT=on` (already on in `wrangler.worker.jsonc` for MVP).
6. Trip portal chat posts to `/api/panfilo/case/message` and listens on `/api/panfilo/case/stream`.

## Non-negotiables

- No sensitive tool execution without human approval.
- No definitive legal answer without official citation metadata.
- No secrets in code; structured logs with PII redaction.
- Degraded mode: if the LLM fails, case/checklist/docs/tasks remain readable via Supabase.
