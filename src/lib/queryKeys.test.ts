import { describe, expect, it } from 'vitest';
import {
  PRIVATE_QUERY_ROOTS,
  QUERY_ROOTS,
  normalizeFilters,
  queryKeys,
  viewerScoped,
} from './queryKeys';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

describe('viewerScoped', () => {
  it('appends the viewer id to the key', () => {
    expect(viewerScoped(['messages', 'unread'], USER_A)).toEqual(['messages', 'unread', 'viewer', USER_A]);
  });

  it('produces a different key for a different viewer', () => {
    const a = viewerScoped(['profiles', 'saved'], USER_A);
    const b = viewerScoped(['profiles', 'saved'], USER_B);
    expect(a).not.toEqual(b);
  });

  it('never omits the viewer segment for an anonymous/unresolved session', () => {
    // Omitting it entirely would let an anonymous result and a signed-in one
    // (once resolved) collide on the same cache entry — the exact mechanism a
    // private-data leak between sessions would take.
    const anon = viewerScoped(['profiles', 'saved'], null);
    const alsoAnon = viewerScoped(['profiles', 'saved'], undefined);
    expect(anon).toEqual(['profiles', 'saved', 'viewer', 'anonymous']);
    expect(anon).toEqual(alsoAnon);
    expect(anon).not.toEqual(viewerScoped(['profiles', 'saved'], USER_A));
  });
});

describe('normalizeFilters', () => {
  it('produces the same key regardless of property order', () => {
    const a = normalizeFilters({ status: 'open', city: 'Lisboa' });
    const b = normalizeFilters({ city: 'Lisboa', status: 'open' });
    expect(a).toBe(b);
  });

  it('produces a different key for different filter values', () => {
    expect(normalizeFilters({ city: 'Lisboa' })).not.toBe(normalizeFilters({ city: 'Porto' }));
  });

  it('treats undefined, null and empty string as absent', () => {
    const bare = normalizeFilters({ status: 'open' });
    expect(normalizeFilters({ status: 'open', city: undefined })).toBe(bare);
    expect(normalizeFilters({ status: 'open', city: null })).toBe(bare);
    expect(normalizeFilters({ status: 'open', city: '' })).toBe(bare);
  });

  it('has a stable representation for no filters at all', () => {
    expect(normalizeFilters(undefined)).toBe('none');
    expect(normalizeFilters(null)).toBe('none');
    expect(normalizeFilters({})).toBe('none');
    expect(normalizeFilters({ city: undefined })).toBe('none');
  });
});

describe('queryKeys factory', () => {
  it('every domain root key is a single-element tuple matching its root', () => {
    expect(queryKeys.feed.all).toEqual(['feed']);
    expect(queryKeys.shorts.all).toEqual(['shorts']);
    expect(queryKeys.messages.all).toEqual(['messages']);
    expect(queryKeys.profiles.all).toEqual(['profiles']);
    expect(queryKeys.bookings.all).toEqual(['bookings']);
  });

  it('every booking key sits under the bookings root, so one invalidation reaches the whole schedule', () => {
    const keys = [
      queryKeys.bookings.list(USER_A, 'specialist', 'requests'),
      queryKeys.bookings.withCounterpart(USER_A, 'other'),
      queryKeys.bookings.menu(USER_A, 'biz-1'),
      queryKeys.bookings.slots(USER_A, 'svc-1', '2026-10-19'),
      queryKeys.bookings.myServices(USER_A),
      queryKeys.bookings.availability(USER_A),
      queryKeys.bookings.panfiloMode(USER_A),
      queryKeys.bookings.panfiloInbox(USER_A, 'new'),
      queryKeys.bookings.panfiloSlots(USER_A, 60, '2026-10-19'),
      queryKeys.bookings.panfiloRequests(USER_A),
      queryKeys.bookings.eventReservations(USER_A),
    ];
    for (const key of keys) expect(key.slice(0, 1)).toEqual(queryKeys.bookings.all);
  });

  it('a booking list, a week of slots and a scope never share a cache entry with another', () => {
    expect(queryKeys.bookings.list(USER_A, 'customer', 'past')).not.toEqual(queryKeys.bookings.list(USER_A, 'customer', 'upcoming'));
    expect(queryKeys.bookings.list(USER_A, 'customer', 'upcoming')).not.toEqual(queryKeys.bookings.list(USER_A, 'specialist', 'requests'));
    expect(queryKeys.bookings.slots(USER_A, 'svc-1', '2026-10-19')).not.toEqual(queryKeys.bookings.slots(USER_A, 'svc-1', '2026-10-26'));
    expect(queryKeys.bookings.menu(USER_A, 'biz-1')).not.toEqual(queryKeys.bookings.menu(USER_A, 'biz-2'));
  });

  it('detail keys are prefixed by their domain, so a root invalidation reaches them', () => {
    const detail = queryKeys.profiles.detail('p1');
    expect(detail.slice(0, 1)).toEqual(queryKeys.profiles.all);

    const thread = queryKeys.messages.thread(USER_A, 'conv-1');
    expect(thread.slice(0, 1)).toEqual(queryKeys.messages.all);
  });

  it('viewer-scoped factories differ per viewer for every private domain', () => {
    const pairs: Array<[unknown, unknown]> = [
      [queryKeys.messages.conversations(USER_A), queryKeys.messages.conversations(USER_B)],
      [queryKeys.messages.unread(USER_A), queryKeys.messages.unread(USER_B)],
      [queryKeys.notifications.list(USER_A), queryKeys.notifications.list(USER_B)],
      [queryKeys.profiles.saved(USER_A), queryKeys.profiles.saved(USER_B)],
      [queryKeys.profiles.joinedGroups(USER_A), queryKeys.profiles.joinedGroups(USER_B)],
      [queryKeys.bookings.list(USER_A, 'customer', 'upcoming'), queryKeys.bookings.list(USER_B, 'customer', 'upcoming')],
      [queryKeys.bookings.withCounterpart(USER_A, 'other'), queryKeys.bookings.withCounterpart(USER_B, 'other')],
      [queryKeys.bookings.menu(USER_A, 'biz-1'), queryKeys.bookings.menu(USER_B, 'biz-1')],
      [queryKeys.bookings.slots(USER_A, 'svc-1', '2026-10-19'), queryKeys.bookings.slots(USER_B, 'svc-1', '2026-10-19')],
      [queryKeys.bookings.myServices(USER_A), queryKeys.bookings.myServices(USER_B)],
      [queryKeys.bookings.availability(USER_A), queryKeys.bookings.availability(USER_B)],
      [queryKeys.bookings.panfiloMode(USER_A), queryKeys.bookings.panfiloMode(USER_B)],
      [queryKeys.bookings.panfiloInbox(USER_A, 'new'), queryKeys.bookings.panfiloInbox(USER_B, 'new')],
      [queryKeys.bookings.panfiloSlots(USER_A, 60, '2026-10-19'), queryKeys.bookings.panfiloSlots(USER_B, 60, '2026-10-19')],
      [queryKeys.bookings.panfiloRequests(USER_A), queryKeys.bookings.panfiloRequests(USER_B)],
      [queryKeys.bookings.eventReservations(USER_A), queryKeys.bookings.eventReservations(USER_B)],
      [queryKeys.community.myInPerson(USER_A), queryKeys.community.myInPerson(USER_B)],
      [queryKeys.community.myGroups(USER_A), queryKeys.community.myGroups(USER_B)],
      [queryKeys.credits.balance(USER_A), queryKeys.credits.balance(USER_B)],
      [queryKeys.admin.userStats(USER_A), queryKeys.admin.userStats(USER_B)],
      [queryKeys.shorts.config(USER_A), queryKeys.shorts.config(USER_B)],
      [queryKeys.feed.shortsGrid(USER_A), queryKeys.feed.shortsGrid(USER_B)],
      [queryKeys.feedInteractions.forViewer(USER_A, 1), queryKeys.feedInteractions.forViewer(USER_B, 1)],
    ];
    for (const [a, b] of pairs) {
      expect(a).not.toEqual(b);
    }
  });

  describe('feedInteractions is a separate root from feed, not a child of it', () => {
    it('does NOT start with the persisted "feed" root', () => {
      // The whole point of the separate root. isPersistablePublicQueryKey
      // starts from queryKey[0], and 'feed' is on the public allowlist — so
      // viewer-specific like/save/repost state is kept off that root rather
      // than resting on the viewer marker alone. queryPolicy.test.ts asserts
      // the persistence side; this asserts the key shape that makes it true.
      const key = queryKeys.feedInteractions.forViewer(USER_A, 2);
      expect(key[0]).toBe('feed-interactions');
      expect(key[0]).not.toBe('feed');
    });

    it('scopes by viewer AND by how many feed pages are loaded', () => {
      const onePage = queryKeys.feedInteractions.forViewer(USER_A, 1);
      const twoPages = queryKeys.feedInteractions.forViewer(USER_A, 2);
      // pageCount is genuine identity, not a refresh nonce: the set of posts
      // this query answers for really does grow as more feed pages load.
      expect(onePage).not.toEqual(twoPages);
      expect(twoPages).toContain(2);
      expect(twoPages).toContain('viewer');
      expect(twoPages).toContain(USER_A);
    });

    it('never collides an anonymous viewer with a signed-in one', () => {
      expect(queryKeys.feedInteractions.forViewer(null, 1))
        .not.toEqual(queryKeys.feedInteractions.forViewer(USER_A, 1));
    });
  });

  it('event and geo list keys normalise their filters', () => {
    const a = queryKeys.events.list({ city: 'Lisboa', category: 'workshop' });
    const b = queryKeys.events.list({ category: 'workshop', city: 'Lisboa' });
    expect(a).toEqual(b);
  });

  it('reference keys carry no viewer or filter — they are the same for everyone', () => {
    expect(queryKeys.reference.geo()).toEqual(['reference', 'geo']);
    expect(queryKeys.reference.geo()).toEqual(queryKeys.reference.geo());
  });
});

describe('PRIVATE_QUERY_ROOTS', () => {
  it('is a subset of the known QUERY_ROOTS', () => {
    for (const root of PRIVATE_QUERY_ROOTS) {
      expect(QUERY_ROOTS).toContain(root);
    }
  });

  it('marks messages, notifications, bookings, credits and admin as private', () => {
    for (const root of ['messages', 'notifications', 'bookings', 'credits', 'admin'] as const) {
      expect(PRIVATE_QUERY_ROOTS).toContain(root);
    }
  });
});
