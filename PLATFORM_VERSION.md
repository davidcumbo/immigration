# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.9** |
| **Name** | Isolate pool 2k + sticky JWKS (100k browse) |
| **Declared** | 2026-11-12 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.8**: soak `5ec90ac9` still showed ~53k OOM and 401s from 10k VUs when JWKS went stale/null and local mode fell through to Auth. Cap the in-isolate post pool at 2k (engagement head) and never clear the last good JWKS / never Auth-fallback in local mode on "unknown".

## 1.0.9 contents

- `POOL_SIZES.posts` → 2_000 (Worker + refresher); SQL ceiling stays 20k
- JWKS: keep last good keys while refreshing; do not null on max-age before refetch
- `AUTH_REMOTE_CHECK=local`: "unknown" / non-valid → refuse without GoTrue (no Auth amplifier)
- Keeps 1.0.8 isolate memo, digest auth cache, cold viewer fail-open, session/candidate cuts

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
