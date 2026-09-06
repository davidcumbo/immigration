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
