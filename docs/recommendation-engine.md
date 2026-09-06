# Unified Personalization & Recommendation Engine

Personalizes ten surfaces from one interest profile: home feed, stories, people,
specialists, services, communities, jobs, accommodation, events and blog.

## The one thing to understand first

This is **built on the Paths layer, not beside it.** Paths (`20260902120000_paths_core.sql`)
already had the hard parts right — a content graph stored as data, an append-only signal
log, a decayed interest rollup with confidence gating, ranking weights as data, and
maintenance amortised onto ingestion instead of a cron job. What it lacked was breadth: it
only understood video, its interest model had no topic dimension and no sense of "recent",
and although its ingestion RPC already accepted `job_view` / `specialist_view` /
`community_view` / `event_view` / `search`, **no client had ever sent one.**

So the engine reuses, rather than replaces:

| Concern | Owned by | Status |
|---|---|---|
| Behavioural log | `path_signal_events` | reused; 3 columns added |
| Classifier vocabulary | `path_keywords` (263 rows) | reused unchanged |
| Content graph | `path_content_tags (kind, target_id)` | widened 2 → 11 kinds |
| "What are they trying to do?" | `user_intent_scores` | reused; written by both RPCs |
| Intent scoring weights | `paths_settings.scoring` | reused as the source of truth |
| Config-as-data pattern | `paths_settings` / `shorts_settings` | mirrored |

`user_intent_scores` stays the single answer to "what is this person trying to accomplish".
The engine writes into it rather than keeping a rival copy that could drift.

## Flow

```
              explicit preferences ─┐
   registration profile (cold start)├─→ rec_viewer_profile()  ← the unified profile
        user_affinity_scores ───────┘         │
                  ▲                            │
                  │                            ▼
   rec_record_events ──→ path_signal_events   per-surface candidate generation
   (batched, clamped,    user_intent_scores    (bounded pools, never the whole table)
    server-weighted)     recommendation_exposures      │
                                                       ▼
                                            ranking (per surface, different formulas)
                                                       │
                                                       ▼
                                     safety: moderation / expiry / privacy filters
                                                       │
                                                       ▼
                                     negative feedback + fatigue suppression
                                                       │
                                                       ▼
                                     diversity as a SORT KEY (never a filter)
                                                       │
                                                       ▼
                                        ranked ids + reason codes → client
```

## Data model

| Table | Holds |
|---|---|
| `recommendation_settings` | Kill switches, per-surface flags, per-surface weights, candidate mix, hard limits, event weights, the cold-start mapping. One row. |
| `user_affinity_scores` | The unified profile: `(user_id, dimension, value)` → `long_score` + `short_score`. Dimensions: topic, country, city, intent, industry, language, stage, category. |
| `user_content_preferences` | What the user *said*: the two switches, destinations, cities, topics, goals, languages. |
| `user_negative_feedback` | Scoped "not interested": entity (permanent), author/country/topic (expiring). |
| `recommendation_exposures` | Per-(user, entity) impression rollup driving fatigue. A rollup, not a log. |
| `recommendation_rate_limits` | Deny-all ingestion counters. |

### Long-term vs short-term

Both scores receive the **same gain** from an event and diverge only through decay —
30-day and 2-day half-lives. They are two views of one history, so they can never disagree
about what happened. Ranking blends them (`w_long`, `w_short`), normalizes each dimension
by its own maximum, drops anything under `min_interest`, and keeps at most 12 values per
dimension. That cap is the concrete guard against one burst of activity dominating.

## Ingestion

`rec_record_events(p_events jsonb, p_surface text)` — batched, clamped, rate-limited.

- **The client never sends a score.** It reports what happened; weights live in
  `recommendation_settings.event_weights` and are never exposed.
- **A report is a safety signal, not a taste signal.** `entity_report` contributes exactly
  zero interest evidence — it suppresses the item and moderation handles the rest.
- **Raw search text is never stored.** The query is matched against `path_keywords` at
  ingestion and only the derived topics/country are persisted.
- **One bad event never discards the batch.** Unknown types and unparseable uuids are
  skipped individually.
- Client-side: buffer in memory, flush at 10s / 40 events / `visibilitychange` /
  `pagehide`. Impressions dedupe per session.

> **Two ingestion RPCs exist and only one may receive a given event, or it is scored
> twice.** `rec_record_events` is live; `paths_record_signals` remains deployed, unchanged,
> as the rollback target behind `PATHS_SIGNALS_VIA_REC_ENGINE` in `pathsClient.ts`.

### Adding an event type

The vocabulary lives in **three** places and all three must change together:

1. the `path_signal_events.event_type` CHECK constraint,
2. the allowlist inside `rec_record_events`,
3. `RecEventType` in `src/lib/recommendations/types.ts`.

Widening only the constraint makes new events **silently dropped** rather than rejected.
This has bitten the codebase twice.

## Ranking

`rec_recommend(surface, limit, offset)` dispatches to a per-surface function. They
deliberately do **not** share a formula — a Story, a specialist and a job have different
objectives, and one formula would make all three worse:

- **Stories** — relationship first (`w_social` 6.0 vs `w_interest` 1.5); 8-hour freshness
  half-life on a 24-hour object; the viewer's own story always sorts first.
- **Specialists** — destination and verification dominate. Follower count contributes
  **nothing**; ranking must not imply an endorsement the platform has not made. Rating is
  damped by review count.
- **Communities** — activity, not size. Member count is log-damped at weight 0.4 so a large
  dead group cannot outrank a small live one.
- **Jobs / accommodation** — country dominates (4.5); accommodation adds city.
- **Events** — imminence replaces freshness.
- **People** — shared group *count*, never a list. No message content, dating data or
  location history is read.
- **Home feed** — interest + country + social + log-damped engagement + freshness, with a
  deterministic per-(viewer, post) hashed exploration term rather than `random()`, so
  pagination is stable and cannot duplicate across pages.

**Diversity is a sort key, never a filter.** Applying the per-author and per-topic caps as
a `WHERE` clause starved the feed to 6 items for a requested 10. Capped-in items sort
first; overflow backfills behind them.

## Safety

Surface functions are `SECURITY DEFINER`, so **RLS does not apply** and each one re-forces
the public-safe subset by hand — approved posts, active businesses and services, active
accommodation, published blog posts, unexpired stories, non-banned profiles. If a
visibility rule changes anywhere, it must change here too;
`supabase/tests/recommendations_authorization.mjs` asserts each one.

## Privacy

- No table grants to `anon` **or** `authenticated` on any of the six tables. `anon` can
  execute nothing. Ranking internals (`rec_viewer_profile`, `rec_match_keywords`,
  `rec_credit_*`, `rec_rate_limit`) are not client-callable.
- Explanations are closed reason **codes**, rendered client-side. A code cannot leak a
  score or another user's name the way generated prose could.
- `useActivity: false` **erases** the behavioural profile rather than freezing it — keeping
  old inferences while refusing new ones would be a lie of omission.
- Recommendation query keys are viewer-scoped and on `PRIVATE_QUERY_ROOTS`, so no ranking
  is ever written to the persisted localStorage cache.

## Performance

- Candidate pools are bounded (`candidate_pool`, default 300). Ranking never scans a whole
  table.
- The content graph is denormalised (`author_id`, `business_id`, `entity_created_at` on the
  tag row) so ranking does not join back into eleven parent tables.
- **No cron.** Decay, retention pruning and classification backfill are amortised onto
  ingestion — retention on a 2% sample of calls. `pg_cron` on this instance opens a real
  connection per run against a 60-connection ceiling and has taken the site down before.
- Client integration reorders at render over the existing shared catalogue query, so no
  page gained a second content fetch.

## Configuration

Everything tunable is data in `recommendation_settings`: `recommendations_enabled`,
`learning_enabled`, `rollout_percent`, per-surface `surfaces`, per-surface `weights`, the
candidate `mix`, `limits`, and `event_weights`. Changing ranking does not need a deploy.
None of it is exposed to clients — publishing the weights would publish exactly which
actions move a score.

## Tests

```
npx vitest run src/lib/recommendations        # 28 unit tests
npm run test:recommendations                  # 37 database behavioural checks
```

The database suite covers authorization (cross-user reads/writes, forged payloads, the
grant surface), safety (every surface's moderation/expiry filter), behaviour (cold start,
learning, negative feedback, both opt-out switches) and resilience (malformed input, kill
switch, pagination stability, clamping).

## Not built

Deliberately deferred, with the architecture left ready for them:

- **Embeddings / pgvector.** The extension is available but not installed. Structured
  matching over 263 keywords is sufficient at current corpus size, and embeddings would add
  an async generation pipeline this instance has no headroom for. `classifier_version` on
  the tag row is the seam for selective regeneration.
- **Collaborative filtering.** Needs more behavioural data than exists to beat the
  content-based path; would amplify popularity bias today.
- **A trained ranking model.** The feature shapes (user features, candidate features,
  relationship features, negative-feedback history) are already what a model would consume;
  ranking is one function per surface, so it is replaceable without touching ingestion,
  candidate generation or safety.
- **A blocking system.** The platform has none — no `user_blocks` table exists. People
  recommendations therefore cannot honour blocks, only dismissals. This is a platform gap,
  not an engine gap, and should be closed before people discovery is promoted heavily.

---

# Phase 2 — blocking, integration and measurement

## Blocking and muting

`user_blocks (blocker_id, blocked_id, kind, reason, created_at)`, `kind ∈ {block, mute}`.

| | block | mute |
|---|---|---|
| Direction | **symmetric** | one-way |
| Discovery | neither is recommended to the other, on any surface | the muter stops seeing the muted |
| Messaging | refused both ways, in the `direct_messages` INSERT policy | unaffected |
| Visible to the other party | no — RLS is blocker-only | no |

**The stated product rule.** A block removes **discovery and interaction**, not the
historical record. If A blocks B, a post B wrote in a community A is in does not vanish and
B's name still renders on it.

That is a deliberate decision, not an omission. Enforcing full erasure would mean making
`profiles` rows unreadable to the blocker — and `profiles` is read by the feed, comments,
messages, event attendance and admin. A profile row disappearing mid-join renders a post
with *no author*, not *no post*: the blast radius is the whole app and the failure is
silent corruption of unrelated screens. Discovery and interaction are where a block
actually protects someone, and those are enforced completely.

**Surfaces protected.** All ten recommendation surfaces, people search, and direct
messaging. This came almost free: every surface already routed its eligibility decision
through `rec_blocked()`, so teaching that one helper about blocks covered all of them.
Blocking is evaluated **first** and is never weighted — there is no score high enough to
surface a blocked person.

**Performance.** `rec_excluded_user_ids()` resolves the viewer's whole exclusion set once
per request into a `uuid[]` carried on the profile, so the per-row check reads memory
instead of joining `user_blocks`. Measured at **1.56 ms** per request.

**Not covered:** raw profile-page access (see above), and there is no *initiate a block*
button wired into a screen yet — the RPC, enforcement and tests exist, and Settings can
review and undo blocks, but no current screen offers the action.

## Shorts integration

`shorts_for_you_feed` was **not** replaced. Two connections were added.

**Outbound** — `rec_bridge_short_engagement()` is called **once per
`shorts_record_engagement` batch**, never per event and never per playback second. It
credits only the deltas that function has already computed (`d_completions`, `d_shares`,
…), which are first-time-only guarded, plus the *increase* in `max_percent` — so repeated
batches for the same Short cannot double-count. Signals consumed: watch percentage,
completion, replay, share, follow, profile visit, not-interested. It writes **one** summary
row to the shared log rather than importing Shorts' per-event volume.

**Inbound** — `shorts_for_you_feed` gained one additive term reading the unified profile
(`w_unified_topic` 0.30, `w_unified_country` 0.20) plus block exclusion in its `eligible`
CTE. Existing terms are untouched. Both knobs are config; setting them to 0 disables the
inbound path.

## Stories

Ranking was already `rec_surface_stories` (social affinity weighted 6.0 vs interest 1.5, an
8-hour freshness half-life, the viewer's own story pinned first). Phase 2 wired the client
onto it: `StoriesCoverflow` fetches the ranking under a viewer-scoped, never-persisted key
and reorders at render, leaving its shared cached strip query untouched. Items the ranker
excludes are **removed**, not demoted — on this surface exclusions are blocks and mutes.
`story_open` is now emitted.

Eligibility: expiry (`expires_at > now()`, `status = 'ready'`), blocks, mutes, and scoped
negative feedback. `turismo_posts` has no audience column — visibility is simply
"not expired" — so there is no restricted audience to leak.

## Feed

**Prepared, not live.** `rec_feed_open_session()` ranks a bounded pool once, freezes the
ordering into a short-lived session row, and `rec_feed_session_page()` pages the snapshot,
re-authorizing every id at read time. That makes cross-page ranking exact by construction
rather than by hoping scores hold still.

The client still runs the phase-1 in-page reordering. The switch is
`recommendation_settings.surfaces.home_feed_sessions`, currently **false**.

**What remains** to make it live: point `Feed.tsx`'s `useInfiniteQuery` at the session
cursor `{sessionId, offset}` instead of `{page, turismoCursor}`, decide how the three
non-post sources (turismo, journeys, events) interleave with a snapshot that only orders
posts, and bump `FEED_QUERY_KEY` because the page-param shape changes — an unbumped key
with a changed pageParam shape is precisely the bug that once blanked the feed for every
returning visitor.

## Experiments and metrics

`rec_experiment_variant(user, experiment)` assigns from
`recommendation_settings.experiments` by stable hash of *(user, experiment)* — hashing the
pair rather than the user alone so cohorts are not correlated across tests. The client can
neither choose nor read its variant. Ships with everyone on `control`.

A `BEFORE INSERT` trigger stamps the variant on every event, so all three writers
(`rec_record_events`, the Shorts bridge, the retained `paths_record_signals`) are covered —
a variant stamped by only some would bias every comparison.

`recommendation_daily_metrics (day, surface, variant, event_type, events, users)` is
advanced by `rec_rollup_metrics()` on a watermark over the event id, so a pass never
rescans or double-counts. It runs **before** pruning, so retention can never discard events
the metrics never saw. `rec_admin_metrics(days, variant)` reports impressions, opens,
positive, negative, safety and conversions per surface — with negative feedback reported
**alongside** engagement, never netted into it, because a variant that raises both opens
and hides is not neutral.

Caveat, stated in the payload: distinct-user counts are an upper bound within a day, since
exact distinct counts cannot be summed across rollup batches without keeping the id set.

## Measured latency

`EXPLAIN ANALYZE`, median of 3, production instance:

| RPC | ms |
|---|---|
| `rec_excluded_user_ids` | 1.56 |
| `rec_viewer_profile` | 13.9 |
| `rec_surface_stories(40)` | 22.9 |
| `rec_feed_posts(20)` | 23.2 |
| `rec_surface_specialists(12)` | 23.4 |
| `rec_surface_people(12)` | 26.1 |
| `rec_feed_open_session(200)` | 28.6 |
| `shorts_for_you_feed(10)` | 28.9 |
| `rec_surface_communities(12)` | 43.5 |

Communities is the slowest. Its breakdown, measured rather than assumed: profile 13.5 ms
(once), `rec_blocked` 22.6 ms across 300 candidates, fatigue 7.1 ms, candidate generation
4.8 ms, peer set 2.2 ms. The dominant per-row cost is `rec_blocked`'s `EXISTS` against
`user_negative_feedback` — hoisting entity-scoped suppressions into an array the way blocks
already are is the obvious next optimization, and is not yet done.
