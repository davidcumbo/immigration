# Panfilo AI — architecture & MVP plan

Canonical decision: [ADR 001](./adr/001-panfilo-agent-architecture.md).

## 1. Architecture (textual diagram)

```
Utilizadores / Empresas (Trip · Business)
                │
     Cloudflare CDN + WAF
                │
     Cloudflare Workers (edge API)
       ├── JWT / tenant / RBAC / rate limit
       ├── SSE / WebSocket (via DO)
       └── CaseSessionDO (efémero: lock, stream, last event)
                │
     Cloudflare Queues (por criticidade)
       ai-chat-realtime │ ai-document-processing │ ai-regulatory-refresh
       notifications │ integrations │ dead-letter
                │
     AI Runtime (apps/ai) — FastAPI + LangGraph + Arq/Celery
       ├── Trip Agent graph · Business Agent graph
       ├── Tools (atómicas + HITL)
       ├── OCR / RAG adapters
       └── AsyncPostgresSaver (checkpoints)
                │
     ┌──────────┴──────────┐
     │                     │
 Supabase Postgres      Cloudflare R2
 (verdade + pgvector    (originais imutáveis
  + Realtime + RLS)      + SHA-256)
     │
 Upstash Redis — cache, locks, pub/sub de stream (não é fonte de verdade)
```

## 2. Components

### Cloudflare

| Component | Role |
|---|---|
| Workers | Auth, validation, rate limit, route to DO/queues |
| CaseSessionDO | Ephemeral session, case lock, SSE fan-out |
| Queues | Decouple chat / OCR / regulatory / notify / integrations / DLQ |
| R2 | Immutable originals + short-lived presigned URLs |
| KV | Cache keys `jurisdiction:visa_category:source_version`, rate counters |

### Supabase

| Component | Role |
|---|---|
| Postgres + RLS | tenants/orgs, users, cases, documents, regulatory_*, embeddings, tasks, messages, payments*, audit_logs, ai_runs |
| pgvector | Section embeddings for active regulatory versions only |
| Realtime | Case/doc/approval channel per tenant/case |
| Auth | JWT with tenant_id, user_id, role claims validated again on AI Runtime |

\*Payments tables may exist as stubs until Stripe adapters ship.

### AI Runtime

| Component | Role |
|---|---|
| FastAPI | Internal authenticated endpoints + queue consumers |
| LangGraph | Trip + Business graphs; interrupts for HITL |
| AsyncPostgresSaver | Durable thread state: `tenant:{id}:case:{id}:thread:{conversation_id}` |
| Arq/Celery | OCR, embeddings, reports, follow-ups |
| Tool adapters | Regulations, documents, messaging, payments — write tools require approval |

## 3. Message flow (happy path)

1. User sends message from Trip or Business UI.
2. Worker validates JWT, tenant, RBAC, Zod payload, rate limit.
3. Worker forwards to `CaseSessionDO` which stores last message and enqueues `ai-chat-realtime` with `event_id`, `idempotency_key`, `trace_id`.
4. Worker returns `202 Accepted` (or opens SSE already subscribed on DO).
5. AI consumer pulls event; LangGraph `ainvoke`/`astream` with checkpointer.
6. Tools run (read freely; write/send/pay → interrupt + approval row).
7. Partial events → Redis pub/sub or Realtime → DO → browser SSE.
8. Final result + audit + checkpoint → Supabase; UI updates via Realtime.

## 4. Avoiding Supabase connection exhaustion

- Edge never opens a Postgres connection per session; use pooler transaction mode when edge must query, prefer existing Worker patterns / service role via controlled paths.
- AI workers: small pools (e.g. 5–20) via dedicated PgBouncer; `pool_pre_ping`, `application_name=immitrip-ai-worker`.
- No Postgres connection held open while tokens stream.
- Partition high-volume tables (`audit_logs`, `case_events`, messages) by time when volume justifies it.
- Read replicas for dashboards/reports later.

## 5. Scaling Durable Objects without a bottleneck

- One DO per active case/conversation session id — never one global DO.
- DO is single-threaded; fan-out by sharding on `caseId` / `conversationId`.
- DO does coordination only; work goes to Queues.
- Autoscaling AI on queue depth / p95 / error rate, not on open SSE count.

## 6. Observability without sensitive data

- OTel GenAI spans: tenant, case, thread, agent, model, tokens, cost, latency, tool name, citation ids, schema validation — **not** passport images, full document text, or raw prompts by default.
- Structured JSON logs with PII redaction before export.
- Content capture only behind explicit debug/eval flags in controlled environments.
- Tenant isolation alerts on cross-tenant access attempts.

## 7. Implementation phases

| Phase | Deliverable |
|---|---|
| **P0** | ADR + contracts + `apps/ai` scaffold + schema draft (this goal start) |
| **P1** | Migrations + RLS for cases/documents/audit/HITL; edge enqueue + DO stub |
| **P2** | LangGraph intake + `search_regulations` + `extract_document` + `request_document` (HITL) |
| **P3** | Trip portal + Business consultant panel wired to cases |
| **P4** | OTel + health dashboard metrics hooks + pytest/vitest for HITL + install docs |
| **P5+** | Regulatory ingest pipeline, inbox, payments, bookings, k6 baselines |

## 8. Risks

| Area | Risk | Mitigation |
|---|---|---|
| Security | Cross-tenant leakage | RLS + server-side tenant checks + tests |
| Privacy | PII in LLM/logs | Minimization, consent policy, redaction, no sensitive docs without policy |
| Compliance | Hallucinated law | Citations required; “fonte desconhecida”; human escalate |
| Integration | Invented gov APIs | Adapters only; refuse when source missing |
| Cost | Unbounded LLM | Per-tenant budgets, small models for classify, cache by jurisdiction+visa+version |
| Ops | Dual deploy (Worker + AI) | Clear runbooks; degrade without AI |
| Stack drift | Brief vs live repo | ADR 001; evolve Vite/Workers first |

## 9. MVP definition of done

Evidence required before marking complete:

- [x] Case onboarding creates a persisted case with audit.
- [x] Documents upload to R2 with SHA-256; extract returns structured non-conformities via adapter (OCR stub until provider keys). Immutable `r2_key`/`sha256` guarded by DB trigger.
- [x] Checklist updates from profile/destination/visa type config.
- [x] Regulation answers include structured citations or escalate/refuse (`unknown_source`).
- [x] HITL interrupt blocks outbound `request_document` (approval row); approve + `panfilo_execute_approved_tool` seeds in-app checklist (external channels still blocked). LangGraph intake graph always on (MemorySaver; AsyncPostgresSaver when `DATABASE_URL` is set).
- [x] Consultant panel lists cases, pending docs, approval queue (`/panfilo/cases`).
- [x] Client portal shows status/docs/deadlines and edge chat (`/panfilo/case` → `/api/panfilo/case/*`).
- [x] Automated tests cover HITL gate and tenant isolation smoke.
- [x] Install docs + Dockerfile for `apps/ai` + queue wiring.
- [x] Production AI Runtime URL set + `immigration-panfilo` consumer deployed (`https://immigration-ai.edximmigration7.workers.dev`; Workers Builds + R2 document-bytes proxy).
- [x] Regulatory seed with official AIMA citation path (navigational; no invented rules); lexical RAG over active sections.
- [x] Upload enqueues assisted extract intent (metadata + PDF text-layer assist; image OCR provider still escalates → human review).

## 10. Conflict resolution (brief vs rules)

| Brief fragment | Resolution |
|---|---|
| Next.js 15 greenfield | Deferred; keep Vite for MVP |
| LangGraph.js inside DO | **Rejected** — Python AI Runtime only |
| Qdrant/Pinecone required day one | Start with Supabase pgvector; migrate if needed |
| Web search always on low confidence | Adapter interface; restrict to official domains when enabled; never invent results |
| waitUntil-only Postgres writes for truth | Rejected for agent checkpoints/audit; DO may waitUntil for non-critical telemetry only |
