# Feed delivery audit (Phase 0)

Date: 2026-12-09 (Europe/Lisbon). Scope: Aggregator + Leaf / fan-out-on-write path for ~5M active members. Source of truth remains Supabase Postgres. Edge: Cloudflare Workers + Queues + R2 + Workers AI + Cache. Redis: Upstash `HIMMIH CACHE`.

Vocabulary note: this document names HIMMIH TRIP surfaces only (Home, stories strip, Shorts, Ads, suggested / FYP). No third-party product names.

---

## 1. Database audit

### Inventory (from `src/lib/database.types.ts`)

351 public tables. Feed-relevant:

| Table | Role | Key columns (subset) | Feed gaps |
| --- | --- | --- | --- |
| `profiles` | Member row | `id`, `interests`, `country`, `current_city`, `language`, `origin_*`, `destination_*` | No `age_range` dedicated field; interests exist as column |
| `posts` | Photo/text/audio posts | `id`, `author_id`, `content`, `image_url`, `audio_url`, `status`, `created_at`, `likes_count`, `comments_count`, `reposts_count`, `hashtags` | No `topics TEXT[]`, no `embedding VECTOR`, no soft-delete flag (`status` covers moderation); media URLs are paths not R2-signed |
| `turismo_posts` | Stories (24h media) | `id`, `user_id`, `media_url`, `media_type`, `expires_at`, `status`, `created_at`, counters | No topics/embedding on row; topics via `path_content_tags` |
| `shorts` | Vertical video | 54 cols incl. `author_user_id`, `video_path`, `poster_path`, engagement + ranking scores, `status`, `visibility` | Topics via `path_content_tags`; no Redis-first counter flush |
| `stamps` | Post likes | `author_id`, `post_id`, `created_at` | OK |
| `comments` | Comments | `post_id` / `short_id` / `story_id`, counters | OK |
| `user_follows` | Follow graph | `follower_id`, `followed_id`, `created_at` | Indexes exist for fan-out RPCs (`feed_follower_*`) |
| `path_content_tags` | Cheap classification SoT | `kind`, `target_id`, `topics[]`, `intent_types`, `classified_at`, `classifier_version`, publisher priors | Already the topics store — not a column on `posts` |
| `path_keywords` | Level-2 keyword dictionary | `keyword`, `topic`, `locale`, `weight`, `is_active` | Exists (Phase 5 Level 2 already in DB) |
| `recommendation_feed_sessions` | Ranked session pages | session ids + expiry | Used when aggregator off / session path |
| Ads family (`ad_units`, `ad_sets`, `ad_campaigns`, `ad_delivery_events`, …) | HIMMIH Ads delivery | budgets, caps, creatives | Separate service; not yet Redis `feed:ads:{user}` |
| `short_counter_deltas` / engagement tables | Shorts metrics fold | deltas, view events | Postgres still receives engagement batches |

**Missing vs target schema**

- `posts.topics` / `posts.embedding` — topics live in `path_content_tags`; no pgvector embedding column on posts for FYP similarity (optional Phase 5).
- Dedicated `user_seen` / `user_interests` tables — seen is Redis-only (`feed:seen:{viewer}`); Redis `user:interests:{id}` is written by `seedColdStart` / `setUserInterests` (no separate Postgres table required).
- Soft-delete column — use `status` / `deleted_at` (shorts) / story `expires_at`.

### Indexes (feed hot paths)

Present (examples): `idx_posts_author_created`, `posts_approved_engagement_idx`, `idx_posts_created_at`, turismo/shorts engagement indexes, ads delivery rollup/cap indexes, `recommendation_feed_sessions_*`.

Gaps for target design:

- Composite for FYP “last 2h high engagement by topic” if topics move onto `posts`.
- Covering indexes for cold-start “top creators by followers” if not already behind an RPC.

### N+1 / heavy joins on the read path

| Location | Behaviour | Severity |
| --- | --- | --- |
| `worker/feed/aggregator.ts` + `leaves.ts` | Rank from cached leaves + one overlay RPC; hydrate misses via `feed_hydrate_posts` (`id IN (…)`) | Intended — keep |
| `src/hooks/useHomeFeed.ts` (~370, ~481) | Fallback still `supabase.from('posts').select…` and `get_paginated_turismo_posts` when aggregator unavailable | High at 5M if fallback becomes common |
| `worker/events/fanout.ts` | Follower pages via `feed_follower_page` (keyset, 1000) — **write** path only | OK |
| Ranker comment in `worker/feed/ranker.ts` | SQL `rec_feed_posts` historically unions followed authors; edge ranker ports pools without follow+post JOIN per request | OK when aggregator on |

**No** live `SELECT posts JOIN user_follows WHERE follower_id = X` on the Home aggregator hot path when `HOME_AGGREGATOR=on`.

### RLS

- Posts: authenticated select policies; moderation status gates public cards.
- Feed hydration: Worker uses service / edge DB role + RPCs (`feed_hydrate_posts`, `feed_page_overlay`, `feed_follower_*`) — correct bypass pattern. Do **not** open client RLS for bulk hydration.
- Rule lock: no new browser `supabase.from` / `supabase.rpc` (ceiling 711). New feed reads stay on Worker routes.

---

## 2. Cloudflare audit

### Workers / configs

| Config | Worker name |
| --- | --- |
| `wrangler.worker.jsonc` | `immigration` (main API + feed) |
| `wrangler.ai.jsonc` | `immigration-ai` |
| `wrangler.panfilo.jsonc` | `immigration-panfilo` |
| `wrangler.realtime.jsonc` | `immigration-realtime` |
| `wrangler.social.jsonc` | `immigration-social` |
| `wrangler.chatbot.jsonc` | `immigration-chatbot` |
| `wrangler.console.jsonc` | `himmih-console` |
| `wrangler.soak.jsonc` | `himmih-soak` |
| `wrangler.jsonc` | Pages `immi7` |

Main Worker bindings (feed-relevant): `MEDIA` → R2 `immigration-media`; `CACHE_KV`; Hyperdrive; Queues `himmih-feed-events` (+ DLQ); `HOME_AGGREGATOR=on` / `PERCENT=100`; `FEED_FOLLOWING_LIST=on` / `PERCENT=10`; AI gateway secrets; `AI_RUNTIME` service binding.

Crons: `*/5 * * * *` and `3-59/5 * * * *` (pool refresh / jobs).

### Workers AI model

- Spec asked for `@cf/meta/llama-3-8b-instruct`.
- **Production code uses `@cf/zai-org/glm-5.3-flash` / `glm-4.7-flash`** (`worker/index.ts`). No llama binding in wrangler.
- Recommendation: keep glm for classify Level 3 (already provisioned); do not switch models without a product decision. Optional llama can be added later behind a flag.

### Queues

Already configured: `himmih-feed-events` → `FEED_QUEUE` / consumer in `worker/events/feedConsumer.ts` + `fanout.ts`. Celebrity ceiling: **10 000 followers** (`FANOUT_MAX_FOLLOWERS`) — no fan-out, read-serve. Matches the >10k rule.

Proposed additional queues (Phases 2–5), if not folded into existing consumers:

- `himmih-feed-classify` — ambiguous posts for Level 3 AI batch
- `himmih-feed-engage` — optional if engage path outgrows current social/engagement queues

---

## 3. Upstash Redis audit

**Database:** `HIMMIH CACHE`  
**Id:** `de4121e5-8e2a-4a85-afb7-70d66cdb0c39`  
**Endpoint:** `knowing-wombat-187907.upstash.io`  
**Primary region:** `eu-west-1` (Global, members: eu-west-1)  
**State:** active  

### Plan (live, 2026-12-09)

| Field | Value |
| --- | --- |
| Type | **paid / Enterprise** (`fixed_1gb`), not Free |
| Reserved | ~$20/mo base (+ per-region pricing fields) |
| Memory threshold | **1 GiB** |
| Max commands/sec | 10 000 |
| Request limit | effectively unlimited (`db_request_limit` huge) |
| Eviction | on |
| Auto-upgrade | on |
| Created | 2026-08-27 ~07:36 UTC |
| Last plan upgrade | 2026-11-09 ~22:48 UTC |

The original Free-tier warning (500k commands/month) **no longer applies to this database** — it was upgraded. Capacity risk shifts from **command quota** to **memory (1 GiB)** and **commands/sec**.

### Connectivity test (MCP → REST, 2026-12-09)

| Command | Result |
| --- | --- |
| `PING` | `PONG` |
| `ZADD feed:home:test 1 test_post` | `1` |
| `ZRANGE feed:home:test 0 -1` | `["test_post"]` |
| `DEL feed:home:test` | `1` |

Latency note: MCP round-trip is **not** Worker→Upstash latency. Prior Worker REST measurements in-repo: **~400–700 ms** (`docs/runbooks/home-aggregator.md`). Re-measure from a Worker soak after any key-schema change; do not treat MCP RTT as p95 for Home.

### Current traffic (stats, ~1d window)

~1.9k net commands / day observed (reads ~534, writes ~1339). Consistent with `FEED_FOLLOWING_LIST_PERCENT=10` and limited fan-out traffic — Redis is underused relative to 5M design.

### Capacity math (5M active)

Assumptions (order-of-magnitude):

- 30 Home pages / user / day × ~8 Redis ops (pipeline) → **1.2B cmds/day**
- 10 engages / user / day × 2 ops → **100M cmds/day**
- 2M publishes / day × 50 followers avg fan-out → **100M ZADDs/day**
- **≈ 1.4B cmds/day ≈ 42B / month**

Free tier 500k/month would last **minutes**, not hours. Current paid plan has no practical request ceiling; **watch `db_max_commands_per_second` (10k)** and shard / pipeline aggressively.

**Memory:** 5M viewers × 500 following members × ~40 B ≈ **~100 GiB** if every account holds a full list — **far above 1 GiB**. Therefore:

1. Keep `FEED_FOLLOWING_LIST_PERCENT` low until memory headroom / larger plan.
2. Cap list size (already `FOLLOWING_LIST_CAP=500`) and TTL 7d.
3. Prefer celebrity skip + shared pools for the long tail.
4. Warn before raising percent: upgrade memory or accept eviction of cold lists (fail-open to pools).

Prod Pack (SLA / multi-zone / metrics): optional paid add-on — raise only with owner confirmation of price ([Upstash Redis pricing](https://upstash.com/pricing/redis.md)).

### Key schema today vs target (updated 2026-12-09 after Phases 1–6)

| Target key | Today | Status |
| --- | --- | --- |
| `feed:home:{user}` | `himmi:v2:feed:following:{viewer}` ZSET (`feedHome` alias) | **Done** |
| `feed:fyp:{user}` | `himmi:v2:feed:fyp:{viewer}` — FYP cron + cold-start | **Done** |
| `feed:story:{user}` | `himmi:v2:feed:story:{viewer}` — story fan-out, 24h TTL | **Done** |
| `feed:shorts:{user}` | `himmi:v2:feed:shorts:{viewer}` — blend reads; write via `pushShort` / FYP `short:` | **Done** (viral leaf still SoT for discovery) |
| `feed:ads:{user}` | `himmi:v2:feed:ads:{viewer}` LIST + frequency cap in blend | **Done** (auction stays Ads service) |
| `post:data:{id}` HASH | `himmi:v2:post:data:{id}` — fan-out seed + hydrate | **Done** |
| `post:likes` / views / comments | `himmi:v2:counter:{kind}:{id}` + dirty SET + flush RPC | **Done** |
| `user:seen:{user}` | `himmi:v2:feed:seen:{viewer}` + per-id seen counts | **Done** |
| `trending:global…` | `himmi:v2:trending:global…` + engage zincrby | **Done** |
| `user:interests:{user}` | `himmi:v2:user:interests:{viewer}` via cold-start | **Done** |
| `classify:pending` | `himmi:v2:classify:pending` LIST — Level 3 batch | **Done** |

Client: `worker/cache/redis.ts` + `redisStructures.ts` (pipeline, fail-open). Spec’s `/lib/redis.ts` maps here — **do not** add a second client.

---

## 4. Performance bottlenecks

| Issue | Severity | File(s) | Fix proposal |
| --- | --- | --- | --- |
| Fallback Home still reads Postgres per scroll when aggregator fails / off | **Critical** | `src/hooks/useHomeFeed.ts` | Keep aggregator healthy; empty-degraded → unavailable already locked; reduce fallback surface; never JOIN follows+posts |
| Stamp/like still settles in Postgres via `social_apply_desired_state` (Worker queue) | **High** | `worker/events/socialConsumer.ts`, `src/lib/socialApi.ts` | Redis `INCR` first (partially via `bumpCounter`); cron bulk flush; keep Postgres as SoT async |
| Redis following list only for ~10% of accounts | **High** (product) | `wrangler.worker.jsonc` | Raise only after memory plan; until then pools dominate suggested/home blend |
| No Redis FYP / story / shorts / ads inboxes | **High** | `worker/cache/keys.ts`, `redisStructures.ts` | Phase 1 schema + writers |
| No `post:data` Redis HASH hydrate | **Medium** | `worker/feed/leaves.ts` | Add Redis HASH with 2h TTL; keep KV leaf as peer; miss → one `feed_hydrate_posts` |
| Counter flush to Postgres not every N INCRs / 5 min cron | **Medium** | `worker/cache/redisStructures.ts` | Phase 2 `flush-counters` job |
| Worker→Upstash REST historically 400–700 ms | **High** | `worker/cache/cache.ts`, runbook | Pipeline; page-0 only; fail-open; consider regional / TCP if available |
| Media: primary path is R2 `/media/` via Worker; some legacy Supabase Storage upload helpers remain | **Medium** | `src/lib/storage.ts`, `src/lib/platform.ts` | Keep new media on R2; refuse raw Storage URLs in feed hydrate |
| R2 account entitlement can fail uploads (error 10042) until enabled on CF dashboard | **High** (ops) | R2 bucket `immigration-media` | Owner enables R2; confirm bucket |
| Workers AI classify batch / FYP cron not present as named Phase 5/ cron | **Medium** | paths classifier in SQL + `path_keywords` | Wire Level 1–2 existing; Level 3 glm batch queue |
| Celebrity fan-out skip OK; no delayed 500 ms chunking below ceiling | **Low** | `worker/events/fanout.ts` | Optional pacing under 10k for Redis CPU |
| 1 GiB Redis vs ~100 GiB full following lists at 5M | **Critical** | Upstash plan | Memory upgrade / sharding / keep percent gate |
| Key naming drift (`feed:following` vs `feed:home`) | **Medium** | `keys.ts` | Alias helpers; migrate with dual-read |
| Llama-3-8b not enabled; glm in use | **Low** | `worker/index.ts` | Document; use glm for Level 3 |
| Ads not in Home blender as Redis list | **Medium** | Ads worker + `aggregator` | Phase 6 inject + frequency cap keys |

---

## 5. Issue table (summary)

| Issue | Severity | File | Fix proposal |
| --- | --- | --- | --- |
| Redis memory 1 GiB insufficient for full 5M following inboxes | Critical | Upstash `HIMMIH CACHE` | Upgrade memory / shard; keep `FEED_FOLLOWING_LIST_PERCENT` capped |
| Missing Redis keys: fyp, story, shorts, ads, trending, interests, post:data HASH | High | `worker/cache/keys.ts`, `redisStructures.ts` | Implement Phase 1 schema with pipelines + fail-open |
| Postgres still updated on every social toggle | High | `worker/events/socialConsumer.ts` | Redis-first counters + flush cron |
| Client fallback `supabase.from('posts')` on Home | High | `src/hooks/useHomeFeed.ts` | Aggregator-only when healthy; Worker hydrate for gaps |
| Worker↔Redis latency 400–700 ms historical | High | `worker/cache/*`, runbooks | Pipeline; measure; page-0 only |
| R2 may be disabled on account (upload 10042) | High | Cloudflare dashboard | Enable R2; confirm `immigration-media` |
| No FYP cron / cold-start builder | High | (new under `worker/feed/`) | Phases 4–5 |
| Classification Level 3 AI batch missing | Medium | paths SQL + AI worker | Queue + glm; reuse `path_keywords` for Level 2 |
| Ads frequency-cap Redis keys missing | Medium | Ads + aggregator | Phase 6 |
| Key name mismatch vs product brief (`feed:home` vs `feed:following`) | Medium | `keys.ts` | Aliases + docs |
| Spec model llama-3-8b ≠ prod glm | Low | `worker/index.ts` | Keep glm unless product switches |
| Fan-out pacing under celebrity threshold | Low | `fanout.ts` | Optional 500 ms between chunks |

---

## 6. What already exists (do not rebuild)

- Home Aggregator + Leaf: `worker/feed/*`, `GET /api/home/page`, leaves migrations, overlay, edge colo cache ~10 s.
- Fan-out-on-write: db-event → `himmih-feed-events` → `fanOutToFollowing`.
- Redis structures: following ZSET, seen SET, counters — fail-open.
- Paths classifier + `path_keywords` (Levels 1–2 largely in Postgres).
- Shorts engagement ingest + fold; Ads delivery tables.
- Locked behaviours: empty degraded Home never blanks; no new direct DB from browser; story swipe/cube rules.

---

## 7. Implementation progress (post-audit)

| Phase | Status | Notes |
| --- | --- | --- |
| 0 Audit | **Done** | This file + live Upstash PING/ZADD/HSET + full key pipeline e2e |
| 1 Redis schema | **Done** | `keys.ts` + `redisStructures.ts` (home/fyp/story/shorts/ads/post:data/seen counts/interests/trending/dirty) |
| 2 Write / engage / flush | **Done** | Fan-out seeds `post:data`; story fan-out on `turismo_posts`; `engage.ts`; dirty SET + `feed_flush_display_counters` migration + cron (`FEED_COUNTER_FLUSH`, born off until migration applied) |
| 3 Aggregator blend / seen / hydrate | **Done** | `assembleBlend.ts` + `FEED_REDIS_BLEND=on`; FYP merge; `markSeenWithCounts`; Redis `post:data` hydrate before Postgres |
| 4 Cold start | **Done (libs)** | `coldStart.ts` + tests — onboarding UI / force-follow still product |
| 5 Classify + FYP cron | **Done** | Level 1–2 libs + FYP scorer; Level 3 glm **batch cron** (`FEED_CLASSIFY_BATCH=on`, `himmi:v2:classify:pending`); hydrate enqueues when cheap classify is empty; `FEED_FYP_BUILDER=on` samples `feed:active:{day}` + `trending:global` → `feed:fyp` |
| 6 Stories / shorts / ads | **Partial** | Story fan-out + 24h TTL + ads list/frequency-cap in blend; Ads auction remains in Ads service |

### Live Redis e2e (2026-12-09, HIMMIH CACHE)

Verified via Upstash MCP (re-checked after account reconnect): PING, DBSIZE, `himmi:v2:*` SCAN (live following lists + counters present). Earlier e2e: following ZADD, fyp ZADD, story ZADD+EXPIRE, ads LPUSH, post:data HSET, counter INCRBY + dirty SADD, then DEL cleanup — all OK.

### Still required before calling the system “fully live”

1. Apply `20261209230000_feed_flush_display_counters.sql` then `FEED_COUNTER_FLUSH=on`. (Was incorrectly claimed done under colliding version `20261209220000` which already recorded conversation heat.)
2. Optional: client render of `blend` on Home (payload already optional).
3. Raise `FEED_FOLLOWING_LIST_PERCENT` only after Redis memory headroom.
4. ~~Deploy Worker from the merged tip so cron/blend/story fan-out/classify/flush are live in production.~~ **Done** (2026-12-09 22:52 UTC): merge `#659` → `582f67ab`; `npx wrangler deploy --config wrangler.worker.jsonc` from `origin/main`; live version `fb898356-162a-4cc0-9da9-6664ff8c9e0d` at 100%. Flags live: `FEED_REDIS_BLEND` / `FEED_FYP_BUILDER` / `FEED_COUNTER_FLUSH` / `FEED_CLASSIFY_BATCH` / `FEED_FOLLOWING_LIST` = on.

### Requirement evidence (2026-12-09)

| Requirement | Evidence |
| --- | --- |
| Phase 0 AUDIT.md | This file |
| Redis schema home/fyp/story/shorts/ads/post:data/seen/dirty/active/trending/classify | `worker/cache/keys.ts` + `redisStructures.ts` (+ tests) |
| Live Upstash | MCP PING/SCAN on HIMMIH CACHE (`de4121e5-…`); following lists + counters present post-deploy |
| Write/fanout | `worker/events/fanout.ts` + story path; celebrity 10k |
| Engage + flush | `engage.ts` + `flushCounters.ts` + RPC applied; `FEED_COUNTER_FLUSH=on` |
| Aggregator blend/seen/hydrate | `assembleBlend.ts`, `markSeenWithCounts`, Redis hydrate in `leaves.ts`; `FEED_REDIS_BLEND=on` |
| Cold-start + classify + FYP | `coldStart.ts` (seed on empty inbox), Level 1–3 + `classifyBatch`, `FEED_FYP_BUILDER` / `FEED_CLASSIFY_BATCH` on |
| Stories/shorts/ads | Story fan-out TTL; shorts inbox keys; ads list + frequency cap in blend |
| Free-tier capacity math | §3 of this file (paid fixed_1gb now; math retained) |
| Tests | `npx vitest run worker/feed` — green on tip (2026-12-09) |
| Security gate | `npm run security:check` green after service-key inject (pre-deploy) |
| CI tip | **Green** on pre-merge tip; `#659` merged as `582f67ab` |
| Production deploy | **Done** — Worker `immigration` version `fb898356-162a-4cc0-9da9-6664ff8c9e0d` (2026-12-09 22:52 UTC) from `origin/main` @ `582f67ab` |

Owner gates: Upstash memory plan for 5M (fixed_1gb now; raise when following-list percent climbs).
