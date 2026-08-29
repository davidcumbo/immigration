# Mutation → invalidation dependency map (Phase 5)

Every `useMutation` call site in the app, what it writes, and exactly what
cache it touches on success or failure. Verified against the current source,
not reconstructed from memory — see the file/line for each row. "Root
invalidated" is the literal `queryKey` passed to `invalidateQueries`; where a
mutation instead calls `setQueryData`/`setQueriesData` directly, that is noted
in place of a root.

## TanStack Query mutations

| # | Mutation | File | Strategy | On success | On failure |
|---|----------|------|----------|-------------|------------|
| 1 | `useToggleStamp` | `src/lib/feedInteractionMutations.ts` | OPTIMISTIC | nothing (write already matches server truth) | rollback via snapshot: `feed-interactions` prefix + `FEED_QUERY_KEY` |
| 2 | `useToggleRepost` | `src/lib/feedInteractionMutations.ts` | OPTIMISTIC | nothing | same rollback shape as stamp |
| 3 | `useToggleSave` | `src/lib/feedInteractionMutations.ts` | OPTIMISTIC | `invalidateQueries({ queryKey: queryKeys.profiles.saved(viewer) })` — the one exception; a save also appears in a joined list this mutation cannot synthesise | same rollback shape, plus the save flag itself |
| 4 | `reactionMutation` (turismo) | `src/components/TurismoStories.tsx` | OPTIMISTIC (fixed this phase — was pessimistic + full-list invalidate) | nothing (`increment_turismo_reactions` is an unconditional `+1`, verified live) | rollback: restores the whole `['turismo-posts']` cache from the pre-mutation snapshot |
| 5 | `viewMutation` (turismo) | `src/components/TurismoStories.tsx` | PESSIMISTIC by necessity (fixed this phase — was full-list invalidate, now a 1-row patch) | reads back `views_count` for the one post and patches only that row across every cached page — no full refetch | none (view failures are silent, as before; nothing shown was ever wrong) |
| 6 | `deleteMutation` (turismo) | `src/components/TurismoStories.tsx` | PESSIMISTIC | `invalidateQueries(['turismo-posts'])` | toast, no rollback needed (nothing was shown optimistically) |
| 7 | `updateStatusMutation` (booking approve/reject) | `src/pages/MyReservationsPage.tsx` | PESSIMISTIC | `invalidateQueries({ queryKey: queryKeys.bookings.forBusiness(businessId) })` | toast |
| 8 | `cancelBookingMutation` | `src/pages/MyReservationsPage.tsx` | PESSIMISTIC | same targeted root as #7 | toast |
| 9 | `createPostMutation` | `src/pages/ProfilePage.tsx` | PESSIMISTIC | `invalidateQueries(['feed'])` + `invalidateQueries(['user-posts', authorId])` | toast |
| 10 | `deleteBookingMutation` | `src/pages/ProfilePage.tsx` | PESSIMISTIC | `invalidateQueries({ queryKey: queryKeys.bookings.forUser(viewerId) })` | none surfaced beyond the mutation's own error state |
| 11 | `uploadMutation` (new story) | `src/components/StoryComposer.tsx` | PESSIMISTIC | `invalidateQueries(['turismo-posts'])` + `invalidateQueries(['turismo-stories-strip'])` | `onError` callback prop, surfaced by the caller |
| 12 | `useAssignRole` / `useRevokeRole` / `useSetMemberStatus` / `useCreateIncident` / `useUpdateIncident` / `useCreateReport` / `useSendCommunication` / `useReviewParticipation` / `useVoidContribution` (9 mutations, one shared factory) | `src/hooks/queries/useCommunityManagement.ts` | PESSIMISTIC | `invalidateQueries({ queryKey: [KEY] })` — the WHOLE community-management module root, deliberately: role/status/incident changes ripple across overview, team and audit views in the same admin session | surfaced by each caller |

Rows 7, 8, 10 and 12 were already correct before this phase (targeted roots,
or a deliberately-scoped module root with a written justification) and were
left unchanged. Row 9's `['feed']` root is broader than the other targeted
examples; it predates this phase, is explained in-place by its own comment,
and was not touched here — see "Left unchanged, and why" below.

## Non-Query mutations (component state, not a query cache)

These do not appear above because they were never on TanStack Query — several
domains in this app manage their own list state locally rather than through a
query cache (comments, business follows, one-to-one/group/admin messaging,
notifications). Phase 5's brief is explicit that bringing all of these onto
Query "for architectural purity" is out of scope; what changed is how each one
writes back to its OWN state and reconciles with its OWN realtime channel.

| Mutation | File | Strategy | Cache target | Realtime reconciliation |
|---|---|---|---|---|
| Comment create | `src/components/CommentSection.tsx` `handleSubmit` | HYBRID | local `comments` tree state (`setComments`), keyed by a client-generated UUID used as the real row's `id` | none — no realtime channel exists for comments |
| Business follow/unfollow | `src/components/FollowBusinessButton.tsx` | OPTIMISTIC | local `following`/`count` state | none |
| Business follow (from a Short) | `src/components/shorts/ShortCard.tsx` `onFollow` | OPTIMISTIC (one-directional) | `ShortsFeed.tsx`'s local `items` array via `onCountsChange` | none |
| Outgoing message (1:1) | `src/pages/MessagesPage.tsx` `handleSendMessage` / `retryFailedMessage` | HYBRID (new this phase) | local `messages` array via `appendRealtimeMessage` | own `id`-keyed echo, absorbed as a no-op dedup |
| Notification delete / clear-all | `src/pages/NotificationsPage.tsx` | PESSIMISTIC | local `notifications` array | INSERT event now patches one row in place (fixed this phase — was a full refetch per arrival) |

## Left unchanged, and why

- **`['feed']` invalidation in `ProfilePage.tsx`'s `createPostMutation`**
  (row 9): broader than the other examples, but it already carries its own
  justification comment from an earlier phase (a stray `'posts'` root that
  matched nothing was removed at the same time), and a new post enters
  moderation rather than the feed directly, so the invalidation is dormant
  until approval regardless. Re-scoping it further is a Phase 3/4-era
  decision this phase found no new evidence against, so it was left alone
  rather than re-litigated.
- **`useCommunityManagement.ts`'s whole-module invalidation** (row 12): every
  one of the nine mutations it covers is a low-frequency admin/moderation
  action where cross-view consistency (overview, team, audit all agreeing)
  matters more than shaving one extra query, and the root is already scoped
  to that module alone, not the whole app. Correct as designed.
- **`business_${id}` realtime channel in `BusinessPage.tsx`**: refetches
  `fetchBookings()` / `fetchBusinessNotifications()` on server-filtered
  (`business_id=eq.<id>`) events. Each refetch is already scoped to that one
  business's own data, not a global list, so this is a legitimately narrow
  refetch rather than the "refetch everything" pattern the realtime audit
  was looking for — no change made.

## Realtime → cache reconciliation, fixed this phase

Found during the realtime audit required by this phase (prefer
`setQueryData`/targeted patch over "refetch everything"):

1. **`NotificationsPage.tsx`** — the INSERT handler called `fetchNotifications()`
   (a full re-select of the user's entire notification history) on every
   single new notification. Now prepends the one row from `payload.new`
   directly, preserving the existing "mark read while the page is open"
   behaviour but scoped to that one row's `UPDATE` instead of the whole
   unread set.
2. **`DeactivatedPage.tsx`** — the realtime channel had no relevance check at
   all: any INSERT into `admin_user_messages`, for any user in the system,
   triggered a full re-fetch of this user's own message history on every
   open tab. Now filters client-side on `sender_id`/`receiver_id` (the same
   pattern already used by `AdminPage.tsx` and `MessagesPage.tsx`, since
   Realtime's `filter` option cannot express an OR of two columns) and
   appends the one relevant row directly, de-duplicated by id.
3. **`Dashboard.tsx`**'s support-chat widget — appended every realtime row
   unconditionally, with no de-duplication. Added an id-based dedup guard, so
   a delivery landing during this effect's own re-subscribe window (it
   re-subscribes whenever `adminId` resolves or the chat panel toggles)
   cannot double-append the same message.

`ChatGroupPage.tsx` and `AdminPage.tsx` were also audited and already do this
correctly (targeted `appendGroupMessage`/inline dedup-and-append instead of
refetching); no changes were needed there.

## Story RPC expiry — resolved this phase

`get_paginated_turismo_posts` had no expiry predicate at all (verified via
`pg_get_functiondef` against the live database), so an expired Turismo story
was served on every fresh request, forever, to any authenticated caller —
this was flagged and deliberately deferred in Phase 4. Verified live before
changing it: `expires_at` is nullable, defaults to `now() + 2 days`, and every
row in production today is non-null and still active. Migration
`20260829090000_turismo_posts_expiry_filter.sql` adds
`AND (tp.expires_at IS NULL OR tp.expires_at > now())` to the query — NULL
stays "never expires", matching `storyExpiry.ts`'s existing client-side
convention exactly. Same return shape, same grants (this RPC has never been
anon-reachable — only `authenticated` and `service_role` hold EXECUTE).
Applied and verified against the live function definition.

## Follow/unfollow — audited, not migrated

The only follow/unfollow feature in the app is following a **business page**
(`business_followers`), not a user-to-user social graph. It has two
independent write sites — `FollowBusinessButton.tsx` (the toggle on
`BusinessPage`) and `ShortCard.tsx`'s one-directional `onFollow` (from a
Short) — neither ever mounted for the same viewer+business at the same time,
and neither on TanStack Query. Migrating both onto a shared Query-backed
mutation would mean putting `viewer_following` (currently embedded per-item
in the Shorts feed's own local `items` state) behind a cache key and
migrating `ShortsFeed.tsx` off local state to read it — exactly the "blanket
UI refactor" this phase is scoped to avoid, for a benefit that is marginal
today (both surfaces already refetch their own follow state on mount, so
staleness self-heals). What WAS a real, narrow gap: `FollowBusinessButton`'s
insert didn't tolerate `23505`, unlike every other toggle in this phase — a
retried request after a dropped response would report failure even though
the follow had already landed. Fixed to match the same idempotency pattern
used everywhere else (`ShortCard.tsx`'s own `onFollow` already had it).

## Known gap, not closed this phase: no server-side rate limiting on
high-frequency direct-to-Supabase writes

Every mutation in this document except the Worker-mediated upload/AI/chat/
checkout/Shorts endpoints (which DO have a Durable-Object-backed rate limiter
— see `RateLimiter`/`allowRateLimit` in `worker/index.ts`) writes straight
from the browser to Supabase. RLS controls *who* can write each row; nothing
controls *how often*. The highest-risk gaps by abuse potential:

- **Comments** (`CommentSection.tsx`) — unlimited insert rate, and the only
  content-creation path in this list with no upload-style gate anywhere in
  front of it. Spam/harassment-at-volume is the concrete failure mode.
- **Direct/admin messages** (`MessagesPage.tsx`) — same shape of risk,
  unsolicited-messaging-at-volume.
- **Stamp/repost/save/business-follow toggles** — lower individual harm (no
  content is created), but an automated tapper could inflate engagement
  counters or follower counts with no friction at all.

This was assessed, not silently skipped: building Worker-mediated rate
limiting for these would mean new POST routes for every one of them, moving
each call site off the direct Supabase client, and re-verifying RLS/
authorization equivalence for each — a backend-migration-scale project, not a
mutations-and-caching one, and exactly the kind of change the DB capacity
history on this project (see the free-tier cron incident) argues should get
its own careful phase rather than being bolted on at the end of this one. A
DB-side per-user-per-window check (a trigger or a check function) was also
considered and rejected for the same reason: it would add a new query to the
hottest write paths in the app, which is the same class of change that has
caused real incidents here before. Recommended as a dedicated follow-up
phase, prioritised by the comments and messaging rows above.
