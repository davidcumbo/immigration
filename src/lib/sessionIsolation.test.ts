// @vitest-environment jsdom

/**
 * SECURITY regression tests for client-side cache isolation.
 *
 * These are not performance tests. They protect the guarantee that one
 * account's cached data can never be read by the next account signing in on the
 * same device — the invariant that any future change to persistence (IndexedDB,
 * a service worker, viewer-scoped keys) is most likely to break silently, and
 * whose failure mode is one user seeing another's data.
 *
 * They run against the REAL purge (userCache.purgeAllUserData), the REAL shared
 * queryClient, and the REAL persistence allowlist — not stand-ins — so a change
 * to any of those has to keep these passing.
 *
 * jsdom is required because the purge and the persister both use localStorage.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dehydrate } from '@tanstack/react-query';
import { shouldPurgeCachedUserData } from './sessionIsolation';
import { cacheGet, cacheSet, forgetRetiredSecrets, purgeAllUserData } from './userCache';
import { queryClient } from './queryClient';
import { MEDIA_AUTH_QUERY_ROOTS, PERSISTED_PUBLIC_QUERY_ROOTS, isPersistablePublicQueryKey } from './queryPolicy';
import { PRIVATE_QUERY_ROOTS, queryKeys, viewerScoped } from './queryKeys';
import { FEED_QUERY_KEY, INITIAL_FEED_PAGE_PARAM } from './feedQuery';
import type { HomeFeedPage } from './homeFeed';
import { shouldDehydrateQuery } from '../components/QueryProvider';
import { readSource } from '../test/readSource';

// The video-session token store (lib/mentoring.ts) is real; what it imports to read the session
// (the auth context and the Supabase client) is not what this file is about.
vi.mock('./AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('./supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'session-token' } } }) } },
}));
import { clearMentoringJoins, recallJoin, rememberJoin } from './mentoring';
import { clearActiveCall, getCallState, startCall } from './activeCall';
import { beginHomeFirstPage, homeAggregatorState, homeFirstPageAnswer, resetHomeAggregator, settleHomeFirstPage } from './homeAggregatorClient';
import { adoptSessionBlocksViewer, clearSessionBlocks, sessionBlocks } from './recommendations/blocking';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

/** A video-session join answer: the participant token and the moment it stops being usable. */
const MENTORING_JOIN = {
  authToken: 'participant-jwt', role: 'client' as const, startsAt: '2026-10-15T14:00:00.000Z', endsAt: '2026-10-15T15:00:00.000Z',
  leaveAt: '2026-10-15T15:15:00.000Z', meetingId: 'm1', serviceTitle: 'Agendamento na VFS', counterpartName: 'Ana', counterpartAvatarUrl: null,
};
const MENTORING_NOW = Date.parse('2026-10-15T14:00:00.000Z');

/** Everything AuthContext runs when a session ends or an account changes. */
function runSessionPurge(): void {
  purgeAllUserData();
  queryClient.clear();
  // Module-scope token stores sit outside React Query's cache, so clearing it alone would leave
  // the previous account's still-valid authorization in memory (see AuthContext).
  clearMentoringJoins();
  // And the call in progress, which carries such a token (lib/activeCall.ts).
  clearActiveCall();
  // And the Home aggregator's memory and first pages, and this session's blocks.
  resetHomeAggregator();
  clearSessionBlocks();
}

beforeEach(() => {
  localStorage.clear();
  queryClient.clear();
});

describe('Test 1 — logout', () => {
  it('leaves no private query data behind', () => {
    queryClient.setQueryData(['profile', USER_A], { full_name: 'User A', email: 'a@example.com' });
    queryClient.setQueryData(['messages', USER_A], [{ id: 'm1', content: 'private' }]);
    queryClient.setQueryData(['bookings', USER_A], [{ id: 'b1' }]);
    expect(queryClient.getQueryData(['profile', USER_A])).toBeDefined();

    runSessionPurge();

    expect(queryClient.getQueryData(['profile', USER_A])).toBeUndefined();
    expect(queryClient.getQueryData(['messages', USER_A])).toBeUndefined();
    expect(queryClient.getQueryData(['bookings', USER_A])).toBeUndefined();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('removes the persisted React Query snapshot from localStorage', () => {
    // The key the persister writes under (see queryClient.ts). If that key is
    // ever renamed, purgeAllUserData must be updated with it — this test is
    // what makes that a failing build rather than a silent data leak.
    localStorage.setItem('EDX_PLATFORM_CACHE', JSON.stringify({ clientState: { queries: [] } }));

    runSessionPurge();

    expect(localStorage.getItem('EDX_PLATFORM_CACHE')).toBeNull();
  });

  it('removes namespaced per-user caches', () => {
    cacheSet(USER_A, 'profile-summary', { name: 'User A' });
    expect(cacheGet(USER_A, 'profile-summary')).not.toBeNull();

    runSessionPurge();

    expect(cacheGet(USER_A, 'profile-summary')).toBeNull();
  });

  it('removes the legacy un-namespaced keys older features wrote personal data under', () => {
    localStorage.setItem('panfilo_chat_messages', '[{"role":"user"}]');
    localStorage.setItem('diaspora_relationship_matches', '["someone"]');
    localStorage.setItem('edx_feed_cache', '[]');

    runSessionPurge();

    expect(localStorage.getItem('panfilo_chat_messages')).toBeNull();
    expect(localStorage.getItem('diaspora_relationship_matches')).toBeNull();
    expect(localStorage.getItem('edx_feed_cache')).toBeNull();
  });

  it('removes a Gemini API key an earlier version stored — a secret must not reach the next account', () => {
    localStorage.setItem('GEMINI_API_KEY', 'AIza-someone-elses-key');

    runSessionPurge();

    expect(localStorage.getItem('GEMINI_API_KEY')).toBeNull();
  });

  it('forgets that key at startup too, without waiting for a sign-out', () => {
    localStorage.setItem('GEMINI_API_KEY', 'AIza-someone-elses-key');
    localStorage.setItem('theme', 'light');
    cacheSet(USER_A, 'profile-summary', { name: 'User A' });

    forgetRetiredSecrets();

    expect(localStorage.getItem('GEMINI_API_KEY')).toBeNull();
    // Nothing else is touched: this runs on every load, for a signed-in user too.
    expect(localStorage.getItem('theme')).toBe('light');
    expect(cacheGet(USER_A, 'profile-summary')).not.toBeNull();
  });

  it('forgets the video-session participant token — authorization minted for the account that just left', () => {
    rememberJoin(USER_A, 'booking-1', MENTORING_JOIN, MENTORING_NOW);
    expect(recallJoin(USER_A, 'booking-1', MENTORING_NOW)).toEqual(MENTORING_JOIN);

    runSessionPurge();

    // Still inside its window by the clock: gone because of the purge, not because it expired.
    expect(recallJoin(USER_A, 'booking-1', MENTORING_NOW)).toBeNull();
  });

  it('clears that token store where AuthContext clears the Shorts playback tokens — on sign-out and on an account switch', () => {
    // Asserted on the source, as the wiring sits inside a React provider: the purge sites are
    // the onAuthStateChange branch and signOut(), each already calling clearPlaybackTokenCache().
    const auth = readSource('src/lib/AuthContext.tsx');
    expect(auth).toContain("import { clearMentoringJoins } from './mentoring';");
    expect(auth.match(/clearPlaybackTokenCache\(\);(?:\s*\/\/[^\n]*)*\s*clearMentoringJoins\(\);/g)).toHaveLength(2);
  });

  it('ends the call in progress at the same two sites — no call outlives the account that made it', () => {
    startCall({ bookingId: 'booking-1', userId: USER_A, join: MENTORING_JOIN, media: { audio: true, video: true }, deviceError: null, readyAt: MENTORING_NOW });
    expect(getCallState().call?.userId).toBe(USER_A);

    runSessionPurge();

    expect(getCallState()).toMatchObject({ call: null, shown: false, lastEnd: null });
    const auth = readSource('src/lib/AuthContext.tsx');
    expect(auth).toContain("import { clearActiveCall } from './activeCall';");
    expect(auth.match(/clearMentoringJoins\(\);(?:\s*\/\/[^\n]*)*\s*clearActiveCall\(\);/g)).toHaveLength(2);
  });

  it('forgets whether the Home aggregator served this account, and what its first pages said', () => {
    // The server decides per account who is served: the next account may not be.
    localStorage.setItem('himmih.home.aggregator', JSON.stringify({ state: 'serving', until: Date.now() + 3_600_000 }));
    settleHomeFirstPage(beginHomeFirstPage(), 'served');
    expect(homeAggregatorState()).toBe('serving');

    runSessionPurge();

    expect(localStorage.getItem('himmih.home.aggregator')).toBeNull();
    expect(homeAggregatorState()).toBe('unknown');
    expect(homeFirstPageAnswer().phase).toBe('none');
  });

  it('resets the aggregator and this session\'s blocks where AuthContext clears the rest — on sign-out and on an account switch', () => {
    const auth = readSource('src/lib/AuthContext.tsx');
    expect(auth).toContain("import { resetHomeAggregator } from './homeAggregatorClient';");
    expect(auth).toContain("import { adoptSessionBlocksViewer, clearSessionBlocks } from './recommendations/blocking';");
    expect(auth.match(/resetHomeAggregator\(\);\s*clearSessionBlocks\(\);/g)).toHaveLength(2);
    // And the account a session belongs to is adopted before anything renders with it.
    expect(auth).toMatch(/const adoptSession = \(next: Session \| null\) => \{(?:\s*\/\/[^\n]*)*\s*if \(next\?\.user\) adoptSessionBlocksViewer\(next\.user\.id\);\s*sessionRef\.current = next;/);
  });

  it('forgets this account\'s blocks for the session, and the next account never inherits them; only this account takes its stored ones up again', () => {
    adoptSessionBlocksViewer(USER_A);
    localStorage.setItem('himmih.session.blocks', JSON.stringify([{ viewerId: USER_A, id: USER_B, until: Date.now() + 60_000 }]));
    adoptSessionBlocksViewer(USER_A);
    expect(sessionBlocks().has(USER_B)).toBe(true);

    runSessionPurge();
    expect(sessionBlocks().size).toBe(0);
    adoptSessionBlocksViewer(USER_B);
    expect(sessionBlocks().size).toBe(0);

    runSessionPurge();
    adoptSessionBlocksViewer(USER_A);
    expect([...sessionBlocks()]).toEqual([USER_B]);
  });

  it('does not disturb non-personal browser preferences', () => {
    // Theme and language are device preferences, not personal data. Clearing
    // them on sign-out would be a visible regression (the app would flip theme).
    localStorage.setItem('theme', 'light');
    localStorage.setItem('language', 'pt');

    runSessionPurge();

    expect(localStorage.getItem('theme')).toBe('light');
    expect(localStorage.getItem('language')).toBe('pt');
  });
});

describe('Test 2 — account switch', () => {
  it('purges when a different account takes over without a sign-out in between', () => {
    expect(shouldPurgeCachedUserData('SIGNED_IN', USER_A, USER_B)).toBe(true);
  });

  it('purges on sign-out regardless of which ids are involved', () => {
    expect(shouldPurgeCachedUserData('SIGNED_OUT', USER_A, null)).toBe(true);
    expect(shouldPurgeCachedUserData('SIGNED_OUT', null, null)).toBe(true);
  });

  it('does not purge on a token refresh for the same account', () => {
    // Purging here would clear the cache roughly hourly, for every user.
    expect(shouldPurgeCachedUserData('TOKEN_REFRESHED', USER_A, USER_A)).toBe(false);
    expect(shouldPurgeCachedUserData('USER_UPDATED', USER_A, USER_A)).toBe(false);
  });

  it('does not purge when an anonymous visitor signs in', () => {
    // Nothing personal was cached anonymously, and purging would discard the
    // public feed the visitor just loaded.
    expect(shouldPurgeCachedUserData('SIGNED_IN', null, USER_A)).toBe(false);
  });

  it('makes user A data unreadable to user B after the switch', () => {
    cacheSet(USER_A, 'saved-items', [{ id: 'private-to-a' }]);
    queryClient.setQueryData(['profile', USER_A], { email: 'a@example.com' });

    // The switch A -> B, exactly as AuthContext evaluates it.
    if (shouldPurgeCachedUserData('SIGNED_IN', USER_A, USER_B)) runSessionPurge();

    expect(queryClient.getQueryData(['profile', USER_A])).toBeUndefined();
    expect(cacheGet(USER_A, 'saved-items')).toBeNull();
    // And B cannot reach it under their own namespace either.
    expect(cacheGet(USER_B, 'saved-items')).toBeNull();
  });

  it('namespaces per-user cache so one account cannot read another', () => {
    cacheSet(USER_A, 'profile-summary', { name: 'User A' });
    expect(cacheGet(USER_B, 'profile-summary')).toBeNull();
  });

  it('keys the video-session token by account, so B cannot open A\'s call for the same booking even before the purge', () => {
    rememberJoin(USER_A, 'booking-1', MENTORING_JOIN, MENTORING_NOW);
    expect(recallJoin(USER_B, 'booking-1', MENTORING_NOW)).toBeNull();

    if (shouldPurgeCachedUserData('SIGNED_IN', USER_A, USER_B)) runSessionPurge();

    expect(recallJoin(USER_A, 'booking-1', MENTORING_NOW)).toBeNull();
    expect(recallJoin(USER_B, 'booking-1', MENTORING_NOW)).toBeNull();
  });
});

describe('Test 3 — persisted cache policy', () => {
  it('refuses to persist sensitive query roots', () => {
    for (const sensitiveRoot of [
      'profile',
      'messages',
      'bookings',
      'saved-items',
      'admin',
      'locations',
      'ai-chat',
      'user-stats',
      'business-bookings',
      'credits',
      'finance',
    ]) {
      expect(isPersistablePublicQueryKey([sensitiveRoot])).toBe(false);
    }
  });

  it('never persists short-lived media authorization', () => {
    // Playback tokens and signed media URLs are authorization, not identity:
    // persisting one lets it outlive the session it was minted for, and go
    // stale into a 403 on media that is otherwise fine. Media BYTES are the
    // edge/R2 tier's responsibility; this cache must hold neither.
    //
    // MEDIA_AUTH_QUERY_ROOTS is the real, enforced list (queryPolicy.ts) —
    // imported rather than duplicated here, so the two cannot silently drift.
    for (const mediaAuthRoot of MEDIA_AUTH_QUERY_ROOTS) {
      expect(isPersistablePublicQueryKey([mediaAuthRoot])).toBe(false);
    }
    // And a root that was never on the list either, as a canary against
    // isPersistablePublicQueryKey ever inverting into a denylist by mistake.
    expect(isPersistablePublicQueryKey(['shorts-playback-token'])).toBe(false);
  });

  it('never persists the viewer-specific feed interaction state', () => {
    // The feed payload itself IS persisted (public rows: post text, author,
    // counts). The viewer's own like/repost/save state was split out of it in
    // Phase 4 precisely so it would not ride along under a key with no viewer
    // scoping. This asserts the split actually lands on the safe side —
    // every PRIVATE_QUERY_ROOTS entry must be refused persistence.
    for (const privateRoot of PRIVATE_QUERY_ROOTS) {
      expect(isPersistablePublicQueryKey([privateRoot])).toBe(false);
    }
    // Specifically, and by its real key shape, not just its root string.
    expect(isPersistablePublicQueryKey(
      queryKeys.feedInteractions.forViewer('11111111-1111-4111-8111-111111111111', 1),
    )).toBe(false);
    // While the public feed rows it was split OUT of remain persistable.
    expect(isPersistablePublicQueryKey(FEED_QUERY_KEY)).toBe(true);
  });

  it('never persists a viewer-scoped key, even under a persisted root', () => {
    // The root alone used to decide: the viewer's own event registrations and contributions,
    // their groups and their Shorts grid sit under 'community' and 'feed' and were written to
    // IndexedDB. By their real key shapes:
    expect(isPersistablePublicQueryKey(queryKeys.community.myInPerson(USER_A))).toBe(false);
    expect(isPersistablePublicQueryKey(queryKeys.community.myGroups(USER_A))).toBe(false);
    expect(isPersistablePublicQueryKey(queryKeys.feed.shortsGrid(USER_A))).toBe(false);
    // And for any persisted root, signed in or not: the marker refuses, whatever follows it.
    for (const root of PERSISTED_PUBLIC_QUERY_ROOTS) {
      expect(isPersistablePublicQueryKey(viewerScoped([root], USER_A))).toBe(false);
      expect(isPersistablePublicQueryKey([...viewerScoped([root, 'list'], null), 2])).toBe(false);
    }
    // Their public siblings stay persisted.
    expect(isPersistablePublicQueryKey(queryKeys.community.data())).toBe(true);
    expect(isPersistablePublicQueryKey(queryKeys.community.nationalLeaders(['PT']))).toBe(true);
  });

  it('leaves the viewer\'s own rows out of the snapshot written to the device, and the purge still clears them', () => {
    queryClient.setQueryData(queryKeys.community.myInPerson(USER_A), {
      registrations: [{ event_id: 'e1', contribution_amount: 25 }],
    });
    queryClient.setQueryData(queryKeys.community.myGroups(USER_A), ['g1']);
    queryClient.setQueryData(queryKeys.feed.shortsGrid(USER_A), { pages: [{ items: [{ id: 's1', viewer_liked: true }] }] });
    queryClient.setQueryData(queryKeys.community.data(), { countries: [], totalUsers: 3 });

    // The predicate QueryProvider hands the persister.
    const snapshot = dehydrate(queryClient, { shouldDehydrateQuery });
    expect(snapshot.queries.map((query) => query.queryKey)).toEqual([queryKeys.community.data()]);

    runSessionPurge();
    expect(queryClient.getQueryData(queryKeys.community.myInPerson(USER_A))).toBeUndefined();
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
  });

  it('writes the Home feed to the device only while every page is the shared one, never a viewer\'s own selection', () => {
    // The Home aggregator answers with THIS viewer's ranked posts, without the authors they
    // blocked or muted (worker/feed/aggregator.ts): under a key with no viewer in it, on disk it
    // would tell both. useHomeFeed marks which pages are the same for every viewer.
    const unflaggedPage = (id: string): Omit<HomeFeedPage, 'shared'> => ({
      items: [{ id, type: 'post', authorUserId: USER_B, status: 'approved' }],
      nextPage: 1, nextTurismoCursor: null, fetchedAt: 1, generation: 1, ranked: false,
    });
    const feedPage = (id: string, shared: boolean): HomeFeedPage => ({ ...unflaggedPage(id), shared });
    const persistedFeed = () => dehydrate(queryClient, { shouldDehydrateQuery })
      .queries.filter((query) => query.queryHash === JSON.stringify(FEED_QUERY_KEY));
    const laterPage = { page: 1, turismoCursor: null, generation: 1 };

    queryClient.setQueryData(FEED_QUERY_KEY, { pages: [feedPage('shared-post', true)], pageParams: [INITIAL_FEED_PAGE_PARAM] });
    expect(persistedFeed()).toHaveLength(1);

    // The aggregator's selection for USER_A, as the first page or a later one: the whole feed stays off the device.
    queryClient.setQueryData(FEED_QUERY_KEY, { pages: [feedPage('chosen-for-a', false)], pageParams: [INITIAL_FEED_PAGE_PARAM] });
    expect(persistedFeed()).toEqual([]);
    queryClient.setQueryData(FEED_QUERY_KEY, {
      pages: [feedPage('shared-post', true), feedPage('chosen-for-a', false)],
      pageParams: [INITIAL_FEED_PAGE_PARAM, laterPage],
    });
    expect(persistedFeed()).toEqual([]);

    // Fails closed: a page that does not say (an older build's) is not written either.
    queryClient.setQueryData(FEED_QUERY_KEY, { pages: [unflaggedPage('unflagged')], pageParams: [INITIAL_FEED_PAGE_PARAM] });
    expect(persistedFeed()).toEqual([]);

    // And the sign-out purge still clears what the feed held in memory.
    runSessionPurge();
    expect(queryClient.getQueryData(FEED_QUERY_KEY)).toBeUndefined();
  });

  it('allowlists only public roots, and only by exact match', () => {
    expect(isPersistablePublicQueryKey(['feed', 'v4-object-pageparam'])).toBe(true);
    expect(isPersistablePublicQueryKey(['blog-posts'])).toBe(true);

    // A private root must not slip through by prefixing an allowlisted name.
    expect(isPersistablePublicQueryKey(['feed-private'])).toBe(false);
    expect(isPersistablePublicQueryKey(['my-feed'])).toBe(false);
    // Nor by hiding an allowlisted value deeper in the key.
    expect(isPersistablePublicQueryKey(['messages', 'feed'])).toBe(false);
  });

  it('rejects malformed keys rather than defaulting to persistable', () => {
    expect(isPersistablePublicQueryKey([])).toBe(false);
    expect(isPersistablePublicQueryKey([undefined])).toBe(false);
    expect(isPersistablePublicQueryKey([{ root: 'feed' }])).toBe(false);
    expect(isPersistablePublicQueryKey([123])).toBe(false);
  });

  it('keeps the allowlist frozen so feature code cannot widen it at runtime', () => {
    expect(Object.isFrozen(PERSISTED_PUBLIC_QUERY_ROOTS)).toBe(true);
  });
});
