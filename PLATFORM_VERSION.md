# HIMMIH platform version

| Field | Value |
|---|---|
| **Version** | **1.0.6** |
| **Name** | Read Replicas offload (API load balancer) |
| **Declared** | 2026-11-12 |
| **Source of truth** | GitHub (`davidcumbo/immigration`) |

Shippable patch on top of **1.0.5**: Worker + related configs use the Supabase `*-all` API load balancer; read-only RPCs auto-GET onto Read Replicas; writes/Auth/Hyperdrive stay on Primary. Keeps full 1.0.5 capacity stack (see `.cursor/rules/no-erase-other-sessions.mdc`).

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

## 1.0.4 contents

- `feed_pool_posts` returns up to 20_000 approved posts (engagement-ordered); Worker `POOL_SIZES.posts` + `HOME_SESSION_MAX_IDS` + ranker `candidate_pool` match
- Ranker keeps recent+viral mix when a cut is needed; non-personalized ranks by engagement
- Load-ramp profiles re-included in Search projection + staff people list; short Search queries use title-only path
- Search country Destino links use ISO2 (DB + FE); events stay in the events group

## 1.0.3 contents

- Migration `console_list_people` + partial index (excludes `load-ramp-%@himmih.internal`)
- `fetchConsolePeople` prefers the RPC (fallback: estimated count + hide load-ramp)
- Worker TTL: `FEED_PAGE` 180s, `HOME_SIDEBAR` 3 min
- Capacity phases runbook + no-erase-other-sessions agent rule

## 1.0.2 contents

- Merge `release/combine-panfilo-1.0.2` Ads/community tools into Business Panfilo without dropping case tools
- Remint/continue confirmation cards (Social + Business) when the model describes a write without calling the tool
- `assertAdsAccountAccess` on Ads write prepares that take an account id
- Case desk menu + suggestion chip restored on `/panfilo`

## 1.0.1 contents

- Org ↔ Panfilo business tenant (`panfilo_ensure_business_tenant` + RPCs)
- Case tools on Business Panfilo chat (`list_emigration_cases`, `get_emigration_case`, `list_pending_case_approvals`, `search_emigration_regulations`)
- Nav chat `/panfilo` + case desk `/panfilo/cases` with cross-links
- Prompt/openings identify the Business Agent; never claim visa approval

## Baseline 1.0.0 (2026-11-10)

First version of the entire platform. See git tag / release notes on GitHub.
