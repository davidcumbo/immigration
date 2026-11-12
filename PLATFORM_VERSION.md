# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.11** |
| **Name** | Overlay degrade under DB pressure |
| **Declared** | 2026-11-12 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.10**: soak `2d2eceba` kept Auth clean (0×401/429) but ~8.5k `home_aggregator_failed` leaf=`overlay` under load. Degrade overlay to vector excluded/suppressed authors instead of 503; only overlay authors for the stories strip that will render.

## 1.0.11 contents

- `viewerOverlay` RPC/parse failure → degraded lists with `vector.excludedUsers` ∪ `suppressedAuthors` (never empty-unsafe)
- Overlay author set limited to ranked stories strip (HOME_STORIES_LIMIT), not the full story pool
- Keeps 1.0.10 JWKS KV + local auth without digest cache

## 1.0.10 contents

- JWKS mirrored to `auth:jwks:es256:v1` in CACHE_KV (6h); cold isolates import from KV before HTTP
- `AUTH_REMOTE_CHECK=local`: no SHA-256 digest authCache (denylist + signature only)
- Keeps 1.0.9 2k pool + sticky in-isolate JWKS + no Auth on unknown

## 1.0.9 contents

- `POOL_SIZES.posts` → 2_000 (Worker + refresher); SQL ceiling stays 20k
- JWKS: keep last good keys while refreshing; do not null on max-age before refetch
- `AUTH_REMOTE_CHECK=local`: "unknown" / non-valid → refuse without GoTrue (no Auth amplifier)
- Keeps 1.0.8 isolate memo, digest auth cache, cold viewer fail-open, session/candidate cuts
- KV/colo pool key `n2k` busts the old 20k entry

## 1.0.8 contents

- Isolate memo (15s) for shared feed leaves — avoid re-parse of 20k post pool per concurrent request
- `HOME_SESSION_MAX_IDS` / default `candidate_pool` → 2_000; session reasons only first page window
- `selectPostCandidates`: one date sort (pool already engagement-desc from SQL)
- page-0 `seenAmong` / `rankPosts` on the cut, not the full shared pool
- Auth isolate cache keyed by SHA-256 digest (not raw JWT)
- `loadViewerVector` fail-open to `coldViewerVector` on failed/mismatched RPC (missing still disables aggregator)
- Keeps 1.0.7 local auth + denylist

## 1.0.7 contents

- `AUTH_REMOTE_CHECK=local` in production Worker vars
- `worker/auth/denylist.ts` + `getUserId` / `getUserIdFresh` denylist gate
- `kind: auth_deny` db-event + migration `20261112140000_auth_deny_edge_events.sql` (profiles ban/unban → KV)
- Account delete writes denylist entry
- Keeps 1.0.6 read-replicas + 1.0.5 capacity stack

## 1.0.6 contents

- `SUPABASE_URL` → `https://aqntoiismiwfjnknjhyk-all.supabase.co` (vanity host skips the LB)
- `REPLICA_SAFE_READ_RPCS` + `shouldUseReplicaGet` / `buildRpcRequest` in `worker/supabaseRpc.ts`
- Shared-read DO, feed leaves/pools, overlay/playback/blocks use GET for replica routing
- Runbook `docs/runbooks/read-replicas.md` + `scripts/supabase-read-replicas.mjs`
- Security gate requires Worker wrangler vars on the `-all` host

## 1.0.5 contents

- Feed: `HOME_PAGE_SIZE=10`, cursor pagination, stable ETag/304, Redis counter bumps on toggles
- Social writes: `SOCIAL_TOGGLE_PIPELINE=on` → `himmih-social-toggles` + `social_apply_desired_state` (sync fallback)
- Shorts: 2G/3G `preload=none`, TTFF metric; no player/upload rewrite
- Load: `gen.mjs --network 3g|4g` + alert/dashboard runbook
- Search: Postgres FTS primary + Algolia Free public indexes with quota/timeout fallback
- AI runtime: escalate/get_case/deadlines/HITL drafts + GenAI-safe span attrs
- Workers traces `head_sampling_rate` 5%; `FEED_FOLLOWING_LIST` soak @ 10%
