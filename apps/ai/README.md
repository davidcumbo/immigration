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

## Cloudflare queue wiring

1. Queues (already creatable via wrangler):
   - `panfilo-ai-chat-realtime`
   - `panfilo-ai-chat-realtime-dlq`
2. Main Worker producer binding: `PANFILO_AI_CHAT_QUEUE` in `wrangler.worker.jsonc`.
3. Consumer Worker: `npx wrangler deploy --config wrangler.panfilo.jsonc`
4. Set consumer secrets/vars: `AI_RUNTIME_URL`, `AI_RUNTIME_SHARED_SECRET`.
5. Edge flag: `PANFILO_CASE_AGENT=on`.

## Non-negotiables

- No sensitive tool execution without human approval.
- No definitive legal answer without official citation metadata.
- No secrets in code; structured logs with PII redaction.
- Degraded mode: if the LLM fails, case/checklist/docs/tasks remain readable via Supabase.
