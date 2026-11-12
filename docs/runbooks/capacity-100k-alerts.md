# Capacity ~100k — alert queries & soak (phases 1–4)

**Active destination:** Cloudflare Workers Observability for Worker `immigration` (live fields include `edgeMs`, `edgeFallbacks`) plus Analytics Engine datasets `himmih_db` / `himmih_api` / `himmih_engagement`. Never alert on log lines that could contain PII. Thresholds below are the on-call checklist; export the same SQL into Grafana/Axiom only if that sink is also connected.

## Platform health (dashboards)

| Panel | Source | Notes |
|---|---|---|
| Latency p50/p95/p99 | `himmih_db` quantiles by transport | Edge vs PostgREST |
| Errors by service | Workers metrics + AE `blob3` | Hyperdrive, Redis, Algolia, Stream |
| Cache hit/miss | Redis/KV circuit + feed cache logs | Fail-open must not look like outage |
| Queue depth / backlog | Cloudflare Queues dashboard | Continuous growth = page |
| Shorts TTFF / buffering | Client `shorts-ttff` + media 5xx | Privacy-safe ms only |
| AI cost / tokens | Phase 5 GenAI spans | Not in API Worker |

## Hyperdrive / edge DB

```sql
-- p95 edge vs postgrest (last 1h)
SELECT blob2 AS transport,
       quantileWeighted(0.95)(double1, double3) AS p95_ms,
       sum(double3) AS calls,
       sumIf(double3, blob3 != 'ok') AS errors
FROM himmih_db
WHERE timestamp > NOW() - INTERVAL '1' HOUR
GROUP BY transport;
```

**Alert if:** `transport=edge` error ratio > 5% for 10m, or p95_ms > 2000 for 10m → check tunnel/Access/Hyperdrive; circuit should already fall back to PostgREST.

## Redis

Worker emits cache miss/fallback via existing redis circuit (`circuitBreakerIsOpen`). **Alert if:** sustained open circuit > 5m (platform stays on KV/Supabase).

### Social toggle queue (`himmih-social-toggles`)

Already live in Cloudflare (consumer on `immigration`). Flag `SOCIAL_TOGGLE_PIPELINE=on`. Enqueue failure falls back to sync PostgREST. **Alert if:** DLQ `himmih-social-toggles-dlq` growth or `social_toggle_batch` failed count spike.

### FEED_FOLLOWING_LIST soak raise

Production flag: `FEED_FOLLOWING_LIST=on`, `FEED_FOLLOWING_LIST_PERCENT=10` (`wrangler.worker.jsonc`). Raise only after a clean soak window:

1. Redis circuit open rate ≈ 0 for ≥24h at current percent.
2. Home/feed p95 stable vs PostgREST baseline (no regression in `himmih_db`).
3. No spike in following-list fan-out queue lag.
4. Then bump percent in steps (10 → 25 → 50 → 100); never jump to `all`.

## Algolia

Quota KV key `himmi:v1:algolia:quota:YYYY-MM`. **Alert if:** searchesUsed ≥ 7000 (70% of Free 10k) — Worker already blocks Algolia and uses FTS.

## Queues / Durable Objects

**Alert if:** queue backlog grows for >15m without drain; DO alarm/error rate spike (session/coordination only — never treat DO as primary DB).

## Shorts delivery

Use existing playback/media error rates in Workers metrics + client TTFF. **Alert if:** elevated 5xx on `/media` or token mint failures; sustained high buffering / bitrate collapse (poster + retry UX must remain).

## Security

**Alert if:** cross-tenant access denials spike; authz 403 anomalies; Stripe webhook verify failures. Never page on raw request bodies.

## Traces

`wrangler.worker.jsonc` → `observability.traces.head_sampling_rate = 0.05`. Raise only during controlled incidents; keep invocation_logs false.

## Slow-network load (local)

```sh
node scripts/load/gen.mjs --scenario home-page --base http://127.0.0.1:8787 \
  --fake http://127.0.0.1:54321 --users 100000 --concurrency 1,2,4,8,16 \
  --step-seconds 10 --network 3g
```

Profiles: `3g`, `4g`, `unmetered` (`scripts/load/networkProfiles.mjs`). Explicit `--inject` keys override the profile.
