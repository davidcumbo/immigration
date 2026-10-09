import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('../supabase', () => ({ supabase: { rpc: mocks.rpc, from: mocks.from } }));
const { rpc, from } = mocks;

import { fetchDiscoveryProfile, parseDiscoveryProfile, FOLLOWED_BUSINESSES_CAP, FOLLOWED_USERS_CAP } from './client';
import { UNKNOWN_DISCOVERY_PROFILE } from './types';

/** One chainable table read, resolving to what the test wants back. */
function table(result: { data?: unknown; error?: unknown }) {
  const chain: any = {};
  for (const method of ['select', 'eq', 'order', 'limit', 'gte', 'lt']) {
    chain[method] = vi.fn(() => chain);
  }
  chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return chain;
}

beforeEach(() => {
  rpc.mockReset();
  from.mockReset();
});

describe('discovery profile payload', () => {
  it('reads the server\'s answer and caps the id lists', () => {
    const parsed = parseDiscoveryProfile({
      accompanying: 12,
      communities: 3,
      added_today: 1,
      joined_today: 0,
      positives: 9,
      negatives: 2,
      exposures: 80,
      followed_user_ids: Array.from({ length: FOLLOWED_USERS_CAP + 50 }, (_, index) => `u${index}`),
      followed_business_ids: ['b1'],
    });
    expect(parsed.accompanying).toBe(12);
    expect(parsed.addedToday).toBe(1);
    expect(parsed.exposures).toBe(80);
    expect(parsed.followedUserIds).toHaveLength(FOLLOWED_USERS_CAP);
    // 12 accompanied, so the capped list still covers every one of them.
    expect(parsed.followedComplete).toBe(true);
    expect(parsed.resolved).toBe(true);
  });

  it('stands down from classifying when the reader follows more than the cap carries', () => {
    const parsed = parseDiscoveryProfile({
      accompanying: 900,
      followed_user_ids: Array.from({ length: FOLLOWED_USERS_CAP }, (_, index) => 'u' + index),
    });
    expect(parsed.followedUserIds).toHaveLength(FOLLOWED_USERS_CAP);
    expect(parsed.followedComplete).toBe(false);
  });

  it('stands down from classifying when the followed pages come back at their cap', () => {
    // No page COUNT is in the payload, so a list that fills the cap may have been cut short —
    // and an older followed page would then be labelled as a suggestion.
    const parsed = parseDiscoveryProfile({
      accompanying: 3,
      followed_user_ids: ['a', 'b', 'c'],
      followed_business_ids: Array.from({ length: FOLLOWED_BUSINESSES_CAP }, (_, index) => 'b' + index),
    });
    expect(parsed.followedComplete).toBe(false);
  });

  it('keeps a missing or impossible number unknown rather than calling it zero', () => {
    const parsed = parseDiscoveryProfile({ accompanying: -4, communities: 'many', positives: null });
    expect(parsed.accompanying).toBeNull();
    expect(parsed.communities).toBeNull();
    expect(parsed.positives).toBeNull();
    expect(parsed.followedUserIds).toEqual([]);
  });

  it('refuses a payload that is not an object', () => {
    expect(parseDiscoveryProfile(null)).toEqual(UNKNOWN_DISCOVERY_PROFILE);
    expect(parseDiscoveryProfile([1, 2])).toEqual(UNKNOWN_DISCOVERY_PROFILE);
  });
});

describe('fetching the discovery profile', () => {
  it('asks the RPC once, with the reader\'s own day', async () => {
    rpc.mockResolvedValue({ data: { accompanying: 5 }, error: null });
    const profile = await fetchDiscoveryProfile('me');
    expect(rpc).toHaveBeenCalledTimes(1);
    const [name, args] = rpc.mock.calls[0];
    expect(name).toBe('rec_discovery_profile');
    expect(typeof args.p_day_start).toBe('string');
    expect(Date.parse(args.p_day_end)).toBeGreaterThan(Date.parse(args.p_day_start));
    expect(profile.accompanying).toBe(5);
    expect(from).not.toHaveBeenCalled();
  });

  it('falls back to the reads the rails already made while the function is not deployed', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'not found' } });
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 9).toISOString();
    from.mockImplementation((name: string) => {
      if (name === 'user_follows') return table({ data: [{ followed_id: 'friend', created_at: today }], error: null });
      if (name === 'group_members') return table({ data: [{ group_id: 'g1', joined_at: '2020-01-01T00:00:00Z' }], error: null });
      return table({ data: [{ business_id: 'b1' }], error: null });
    });
    const profile = await fetchDiscoveryProfile('me');
    expect(profile.accompanying).toBe(1);
    expect(profile.addedToday).toBe(1);
    expect(profile.joinedToday).toBe(0);
    expect(profile.followedUserIds).toEqual(['friend']);
    expect(profile.followedBusinessIds).toEqual(['b1']);
    expect(profile.followedComplete).toBe(true);
    // The week's record is not reachable without the engine's own function.
    expect(profile.positives).toBeNull();
    expect(profile.resolved).toBe(true);
  });

  it('does not re-ask three times when the one request merely failed', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: '57014', message: 'canceling statement' } });
    const profile = await fetchDiscoveryProfile('me');
    expect(from).not.toHaveBeenCalled();
    expect(profile).toEqual(UNKNOWN_DISCOVERY_PROFILE);
  });

  it('treats a thrown read as unknown, never as an empty network', async () => {
    rpc.mockRejectedValue(new Error('offline'));
    const profile = await fetchDiscoveryProfile('me');
    expect(profile.accompanying).toBeNull();
    expect(profile.resolved).toBe(false);
  });
});
