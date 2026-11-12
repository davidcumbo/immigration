# ImmiTrip / HIMMIH — architecture for ~100k concurrent navigations

**Stack reality (non-negotiable in this repo):** Vite + React + TypeScript + Tailwind (not Next.js 15). API on Cloudflare Workers Paid + Pages assets. Supabase PostgreSQL / Auth / Realtime. Upstash Redis + CACHE_KV. Shorts pipeline stays as-is. The brief’s Next.js/shadcn list is mapped onto this stack; we do **not** invent a Next rewrite.

**Goal:** low global latency, HA, enterprise security, low mobile data use, controlled degradation — strengthen what exists; do not break working paths.

---

## 1. Final architecture (textual diagram)

```
[Android / browser — slow 3G/4G]
        │  Brotli/Gzip, ETag, SW + IndexedDB offline
        ▼
[Cloudflare CDN + WAF + Bot + Rate limit]
        │
        ├─ static / avatars / immutable R2 media ──► Cache-Control immutable
        │
        ▼
[Workers Paid — immigration]  ◄── Service Binding from Pages (no public workers.dev)
        │  JWT verify · RLS-bound PostgREST (viewer paths)
        │  KV / Upstash Redis (hot) · Queues · DOs (ephemeral only)
        │
        ├─ Hyperdrive ──► Postgres DIRECT (himmih_edge)  [batch/service paths ONLY]
        │                    caching-disabled; transaction advisory locks only
        │
        ├─ PostgREST + anon/user JWT ──► Supabase Postgres + RLS  [all viewer reads/writes]
        │
        ├─ R2 / Images / media HMAC ──► never serve private media from Supabase Storage in prod
        │
        ├─ Algolia Free (public posts/users/events/destinations) ──► fallback FTS
        │
        └─ Queues ──► AI / OCR / webhooks / notifications
                         │
                         ▼
              [FastAPI + LangGraph AI Runtime — OUTSIDE Workers]
                         │  AsyncPostgresSaver · HITL · audit ai_runs
                         ▼
              [Supabase Postgres source of truth + Realtime]
```

**Degradation:** IA/Redis/Algolia/Stream/Hyperdrive fail → checklist/cache/FTS/poster/PostgREST fallback; product stays usable.

---

## 2. Components

| Layer | Components (this repo) |
|---|---|
| **Cloudflare** | Workers Paid (`wrangler.worker.jsonc`), Pages SPA, KV `CACHE_KV`, R2, Queues, DOs (chat/session/rate), Hyperdrive `himmih-edge-db`, WAF/bots scripts, Analytics Engine `himmih_db` |
| **Supabase** | Postgres (+ FTS/trgm/pgvector where migrated), Auth JWT, Realtime, Storage (legacy; prod media via R2), RLS, edge role `himmih_edge` |
| **Redis** | Upstash REST (`worker/cache/redis.ts`) + circuit breaker; timelines/counters structures |
| **AI Runtime** | Separate Workers/FastAPI AI deploy (`cf:deploy:ai`); LangGraph **not** inside the main API Worker |
| **Search** | Postgres FTS primary; Algolia Free public indexes only |
| **Observability** | Workers Logs JSON; Analytics Engine; Sentry (where wired); OTel traces to enable with low sampling |

---

## 3. End-to-end flows

### Message
Client → Worker chat API (auth + rate limit) → Persist via PostgREST/RLS → optional Realtime notify → fan-out/push via Queue when heavy → DO shard only for ephemeral room coordination, never as DB.

### Like
Client → Worker engagement endpoint → enqueue / batch → Hyperdrive `shorts_ingest_engagement_batch` (or PostgREST fallback) → fold counters async → Redis counter bump when available → Realtime optional; UI optimistic with reconcile.

### Upload
Client compresses → Worker measures bytes (image/video profile) → R2 put → DB row = metadata + object key only → HMAC media URLs; no Postgres BLOBs.

### Short
**Do not rewrite player/uploader/data model.** Feed tokens from cached playback facts → R2/Stream bytes behind edge cache → poster first, `preload=none` on metered networks → prefetch next only near end → TTFF/buffering metrics; on Stream failure show poster + retry.

---

## 4. Hyperdrive with Supabase (correct use)

- Binding `HYPERDRIVE` → config created with **direct** Postgres URL (not Supabase pooler).
- Driver: **Postgres.js** only inside `worker/db/hyperdrive.ts` (security gate).
- Role `himmih_edge`: EXECUTE allowlisted functions only — not `service_role` table access.
- **`--caching-disabled`**: all calls are volatile RPCs; Hyperdrive query cache would be unsafe.
- Viewer traffic stays on **PostgREST + JWT + RLS** — never Hyperdrive per user request.
- Prepared/tagged templates only; no `sql.unsafe`.
- Transaction-scoped advisory locks only; no session `SET` reliance across pooled checkouts.
- Secrets live in Hyperdrive config / Access tunnel — never in git.

---

## 5. Avoiding Supabase connection exhaustion

- One Hyperdrive pool globally; Worker opens short-lived Postgres.js clients per batch call and always `end()`.
- Cap concurrent edge paths; circuit opens on transient/58000 → fail over to PostgREST.
- Do **not** open a Postgres connection per HTTP request for viewers.
- Monitor via Analytics Engine (`himmih_db`) p50/p95 by `transport=edge|postgrest`; optional `pg_stat_activity` for `himmih_edge` in runbooks (ops), not in request path.
- Statement timeout 30s on role; Worker call timeout 35s.

---

## 6. Scaling Durable Objects without a hotspot

- Shard by room/user/bucket id — never one global DO.
- DO = leases, rate windows, active session coordination only.
- Durable state → Postgres; DO memory is ephemeral and not source of truth.
- Avoid chatty DO↔DO; prefer Queue for fan-out work.

---

## 7. Protecting sensitive data

- RLS + tenant/user claims validated in Worker; never trust client-only filters.
- No email/phone/cases/docs in Algolia; search-only key never equals admin key in browser.
- Media: short-lived HMAC; private paths not on public CDN without auth.
- Logs/traces: structured JSON, **no** bodies/tokens/PII (invocation_logs off).
- AI: Queues + HITL for sensitive tools; cite regulation source/version/date/jurisdiction or escalate.
- SHA-256 of originals; R2 object refs only in Postgres.

---

## 8. Shorts optimization without structure change

- Keep existing upload profile, playback token mint, and player.
- Delivery: edge cache for tokenized media; poster; adaptive start quality; no autoplay on mobile data; prefetch next only near end.
- Never cache HLS manifests in a way that 404s after Stream updates (prefer Stream’s CDN).
- Measure TTFF, buffering ratio, bitrate, error rate — do not fork Shorts schema.

---

## 9. Implementation phases

| Phase | Focus | Exit criteria |
|---|---|---|
| **0** | This architecture + gap audit vs repo | Doc + checklist agreed with evidence |
| **1** | Hyperdrive health: traces sampling, connection/circuit telemetry, runbook alerts | OTel/Workers traces on low sample; dashboards queries documented |
| **2** | Feed 3-tier + Redis timeline + hybrid fan-out + interaction queues | `FEED_FOLLOWING_LIST` safe soak; cursor 10; no Supabase per scroll when cache warm |
| **3** | Media/Shorts delivery only (cache, preload policy, metrics) | No player/upload rewrite; TTFF metrics emitted |
| **4** | Full OTel GenAI (AI runtime), product dashboards, alert rules, k6 + 3G scenarios | Load scripts green; alert runbook |
| **5** | AI HITL tools / regulatory citation gates (dedicated service) | Tools atomic + audited; Worker stays thin |

---

## 10. Risks

| Risk | Mitigation |
|---|---|
| Enabling Redis timeline / fan-out too fast | Percent flags + shadow + soak (`FEED_FOLLOWING_LIST`) |
| Hyperdrive tunnel / Access outage | Circuit → PostgREST; alert |
| OTel cost / PII in traces | Low `head_sampling_rate`; redaction; no payload logs |
| Algolia Free quota | 70% block + FTS fallback (already) |
| “Next.js rewrite” pressure | Explicitly out of scope — Vite stays |
| Shorts rewrite creep | Hard stop in code review / AGENTS |
| Compliance (AI on docs) | Consent, minimization, HITL, audit_logs / ai_runs |
| Connection storms at 100k | No per-request PG; edge batches only; rate limits |

---

## Gap snapshot (repo + production evidence, 2026-11-12)

Platform **1.0.5** on GitHub/`main` tip `e009b89b`; Worker version `7e67ed79…` @ 100%; Pages Production `main` source `e009b89`. Live Observability (~2h window): `edgeMs` avg ≈ 354 ms, p95 ≈ 395 ms, `edgeFallbacks` sum = 0, error events = 0.

| Requirement | State |
|---|---|
| Hyperdrive + Postgres.js + edge role | **Present + live** (`worker/db/hyperdrive.ts`, binding id, `EDGE_DB=on`, AE `himmih_db`, live `edgeMs`) |
| Feed aggregator + cursor page 10 | **Present** (`HOME_AGGREGATOR` on @ 100%, `HOME_PAGE_SIZE=10`, ETag/304 + Cache-Control) |
| Redis circuit breaker | **Present** |
| Fan-out on write path | **Present** (events/fanout); following list **on @ 10%** soak (raise only after runbook window); Redis display counters bump on social toggles (fail-open) |
| Async social interaction queue | **Present** (`himmih-social-toggles` live; `SOCIAL_TOGGLE_PIPELINE=on`; RPC `social_apply_desired_state`) |
| Media R2 + edge/CDN cache | **Present** (`MEDIA` binding, `serveMedia` + `caches.default` + `Cloudflare-CDN-Cache-Control`) |
| Algolia public + FTS fallback | **Present** (hybrid public search) |
| Workers Logs / traces | **On**; traces **5%** (`head_sampling_rate`); invocation_logs off |
| Dashboards & alerts | **Present** — Workers Observability + AE + runbook thresholds (`capacity-100k-alerts.md`) |
| Shorts 2G/3G preload=none + TTFF | **Present** (`nextCardPreload`, `shorts-ttff`; no player/upload rewrite) |
| Load / 3G scenarios | **Present** (`gen.mjs --network 3g\|4g`, `networkProfiles.mjs`, load tests) |
| LangGraph FastAPI outside Worker | **Present** (`apps/ai`); HITL/read tools; `search_flights`/`search_hotels` remain fail-closed stubs |

---

## 11. Coding rule after this doc

Implement by **phase**, prefer flags, never rewrite Shorts, never use memory as source of truth, never open PG per viewer request, never run LangGraph/OCR/heavy LLM in the API Worker.
