// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => ({
  answer: { data: [] as unknown, error: null as unknown },
  throws: false,
  calls: [] as Array<{ name: string; args: unknown }>,
}));

vi.mock('../supabase', () => ({
  supabase: {
    rpc: (name: string, args: unknown) => {
      rpc.calls.push({ name, args });
      if (rpc.throws) return Promise.reject(new Error('network'));
      return Promise.resolve(rpc.answer);
    },
  },
}));

import { HOME_PAGE_MAX_AGE_MS } from '../homeAggregatorClient';
import { LAST_CLEARANCE_MAX_AGE_MS } from '../homeStrips';
import {
  adoptSessionBlocksViewer,
  answerAskedAt,
  blockUser,
  clearSessionBlocks,
  datedAnswer,
  fetchBlockedAmong,
  knownBlockedAt,
  knownBlocks,
  noteBlocked,
  sessionBlocks,
  subscribeSessionBlocks,
  unblockUser,
  withSessionBlocks,
} from './blocking';

beforeEach(() => {
  rpc.answer = { data: [], error: null };
  rpc.throws = false;
  rpc.calls = [];
  clearSessionBlocks();
  window.localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('fetchBlockedAmong', () => {
  it('asks once about the distinct ids and returns the blocked ones', async () => {
    rpc.answer = { data: ['u2'], error: null };
    await expect(fetchBlockedAmong(['u1', 'u2', 'u1'], { failClosed: true })).resolves.toEqual(new Set(['u2']));
    // By default an id it cannot ask about is simply left out (the feed overlay path, unchanged).
    await expect(fetchBlockedAmong(['u1', 'u2', null])).resolves.toEqual(new Set(['u2']));
    expect(rpc.calls).toEqual([
      { name: 'rec_blocked_among', args: { p_ids: ['u1', 'u2'] } },
      { name: 'rec_blocked_among', args: { p_ids: ['u1', 'u2'] } },
    ]);
  });

  it('with failClosed, an empty list is a real answer: nobody among them is blocked', async () => {
    rpc.answer = { data: [], error: null };
    await expect(fetchBlockedAmong(['u1', 'u2'], { failClosed: true })).resolves.toEqual(new Set());
  });

  it('asks nothing for no ids', async () => {
    await expect(fetchBlockedAmong([], { failClosed: true })).resolves.toEqual(new Set());
    await expect(fetchBlockedAmong([null, undefined])).resolves.toEqual(new Set());
    expect(rpc.calls).toEqual([]);
  });

  it.each([
    ['an error answer', () => { rpc.answer = { data: null, error: { message: 'busy' } }; }],
    ['a network failure', () => { rpc.throws = true; }],
    ['a non-array answer', () => { rpc.answer = { data: {}, error: null }; }],
    ['an array that is not ids', () => { rpc.answer = { data: [{ id: 'u1' }], error: null }; }],
  ])('with failClosed, throws on %s — never "nobody is blocked"', async (_label, arrange) => {
    arrange();
    await expect(fetchBlockedAmong(['u1'], { failClosed: true })).rejects.toBeTruthy();
  });

  it.each([
    ['an error answer', () => { rpc.answer = { data: null, error: { message: 'busy' } }; }],
    ['a network failure', () => { rpc.throws = true; }],
    ['a non-array answer', () => { rpc.answer = { data: {}, error: null }; }],
  ])('by default, still returns an empty set on %s (the feed overlay path, unchanged)', async (_label, arrange) => {
    arrange();
    await expect(fetchBlockedAmong(['u1'])).resolves.toEqual(new Set());
  });

  it.each([
    ['null', [null]],
    ['undefined', [undefined]],
    ['empty', ['']],
    ['null beside a real id', ['u1', null]],
  ])('with failClosed, an id it cannot ask about (%s) throws before asking — its content would be drawn unchecked', async (_label, ids) => {
    rpc.answer = { data: [], error: null };
    await expect(fetchBlockedAmong(ids as (string | null | undefined)[], { failClosed: true })).rejects.toBeTruthy();
    expect(rpc.calls).toEqual([]);
  });
});

describe('what this session knows the viewer blocked or muted', () => {
  it('a block or a mute is remembered once the server recorded it; an unblock forgets it', async () => {
    await blockUser('uX', 'block');
    await blockUser('uM', 'mute');
    expect([...sessionBlocks()].sort()).toEqual(['uM', 'uX']);
    await unblockUser('uX');
    expect([...sessionBlocks()]).toEqual(['uM']);
  });

  it('a block the server refused is not remembered', async () => {
    rpc.answer = { data: null, error: { message: 'busy' } };
    await expect(blockUser('uX')).rejects.toBeTruthy();
    expect(sessionBlocks().size).toBe(0);
  });

  it('tells its subscribers, with a new set each time and the same one in between', async () => {
    const listener = vi.fn();
    const leave = subscribeSessionBlocks(listener);
    const before = sessionBlocks();
    await blockUser('uX');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(sessionBlocks()).not.toBe(before);
    expect(sessionBlocks()).toBe(sessionBlocks());
    leave();
    clearSessionBlocks();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(sessionBlocks().size).toBe(0);
  });

  it('joins a server answer, which it only ever adds to', () => {
    const answered = new Set(['u1']);
    const none: ReadonlySet<string> = new Set();
    expect(withSessionBlocks(answered, none)).toBe(answered);
    expect([...withSessionBlocks(answered, new Set(['uX']))].sort()).toEqual(['u1', 'uX']);
    expect([...withSessionBlocks(none, new Set(['uX']))]).toEqual(['uX']);
  });
});

describe('a block outlives the page it was made on, for as long as a page from before it can arrive', () => {
  const VIEWER = 'viewer-a';
  /** A reload: this page lifetime's memory is gone, the device's storage is not, and the session is adopted again. */
  function reload(viewerId: string) {
    const stored = window.localStorage.getItem('himmih.session.blocks');
    clearSessionBlocks();
    if (stored !== null) window.localStorage.setItem('himmih.session.blocks', stored);
    adoptSessionBlocksViewer(viewerId);
  }

  it('a reload (or a relaunched app) still hides the account, under the account that blocked it only', async () => {
    adoptSessionBlocksViewer(VIEWER);
    await blockUser('uX');
    reload(VIEWER);
    expect([...sessionBlocks()]).toEqual(['uX']);
    reload('viewer-b');
    expect(sessionBlocks().size).toBe(0);
  });

  it('only as long as a page from before it can still arrive: after that the server\'s answers know of it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    adoptSessionBlocksViewer(VIEWER);
    await blockUser('uX');
    vi.setSystemTime(Date.now() + HOME_PAGE_MAX_AGE_MS - 1);
    reload(VIEWER);
    expect(sessionBlocks().has('uX')).toBe(true);
    vi.setSystemTime(Date.now() + 2);
    reload(VIEWER);
    expect(sessionBlocks().size).toBe(0);
  });

  it('a sign-out and the same account back within that time: still hidden — never for another account, and another\'s are kept', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    adoptSessionBlocksViewer('viewer-b');
    await blockUser('uZ');
    clearSessionBlocks();
    adoptSessionBlocksViewer(VIEWER);
    await blockUser('uX');
    clearSessionBlocks(); // sign-out
    expect(sessionBlocks().size).toBe(0);
    adoptSessionBlocksViewer('viewer-b');
    expect([...sessionBlocks()]).toEqual(['uZ']);
    clearSessionBlocks();
    adoptSessionBlocksViewer(VIEWER); // signed in again
    expect([...sessionBlocks()]).toEqual(['uX']);
    clearSessionBlocks();
    vi.setSystemTime(Date.now() + HOME_PAGE_MAX_AGE_MS);
    clearSessionBlocks(); // expired entries are dropped
    expect(window.localStorage.getItem('himmih.session.blocks')).toBeNull();
  });

  it('another tab takes it up at once', () => {
    adoptSessionBlocksViewer(VIEWER);
    window.localStorage.setItem('himmih.session.blocks', JSON.stringify([
      { viewerId: VIEWER, id: 'uX', until: Date.now() + 10_000 },
      { viewerId: 'viewer-b', id: 'uZ', until: Date.now() + 10_000 },
    ]));
    window.dispatchEvent(new StorageEvent('storage', { key: 'himmih.session.blocks' }));
    expect([...sessionBlocks()]).toEqual(['uX']);
  });

  it('another tab\'s unblock lets go of it here too (the stored entry it removed); an entry that merely expired does not', async () => {
    adoptSessionBlocksViewer(VIEWER);
    const until = Date.now() + 10_000;
    const both = JSON.stringify([{ viewerId: VIEWER, id: 'uX', until }, { viewerId: VIEWER, id: 'uM', until }]);
    // Tab A blocks uX and uM: this tab takes them up.
    window.localStorage.setItem('himmih.session.blocks', both);
    window.dispatchEvent(new StorageEvent('storage', { key: 'himmih.session.blocks', oldValue: null, newValue: both }));
    expect([...sessionBlocks()].sort()).toEqual(['uM', 'uX']);
    // Tab A unblocks uX: its stored entry is removed, and this tab lets go of it.
    const onlyM = JSON.stringify([{ viewerId: VIEWER, id: 'uM', until }]);
    window.localStorage.setItem('himmih.session.blocks', onlyM);
    window.dispatchEvent(new StorageEvent('storage', { key: 'himmih.session.blocks', oldValue: both, newValue: onlyM }));
    expect([...sessionBlocks()]).toEqual(['uM']);
    // An expired entry dropped from storage is not an unblock: this tab's own block stays.
    await blockUser('uZ');
    const expired = JSON.stringify([{ viewerId: VIEWER, id: 'uM', until }, { viewerId: VIEWER, id: 'uZ', until: Date.now() - 1 }]);
    window.localStorage.setItem('himmih.session.blocks', onlyM);
    window.dispatchEvent(new StorageEvent('storage', { key: 'himmih.session.blocks', oldValue: expired, newValue: onlyM }));
    expect([...sessionBlocks()].sort()).toEqual(['uM', 'uZ']);
  });

  it('an unblock takes it off the device too; nothing is stored before an account is adopted', async () => {
    adoptSessionBlocksViewer(VIEWER);
    await blockUser('uX');
    await unblockUser('uX');
    expect(window.localStorage.getItem('himmih.session.blocks')).toBeNull();
    clearSessionBlocks();
    await blockUser('uY');
    expect(window.localStorage.getItem('himmih.session.blocks')).toBeNull();
    expect([...sessionBlocks()]).toEqual(['uY']);
  });

  it('a stored value that is not ours is ignored, never trusted', () => {
    window.localStorage.setItem('himmih.session.blocks', JSON.stringify([{ viewerId: VIEWER, id: 7 }, 'uX', null]));
    adoptSessionBlocksViewer(VIEWER);
    expect(sessionBlocks().size).toBe(0);
    window.localStorage.setItem('himmih.session.blocks', '{not json');
    adoptSessionBlocksViewer(VIEWER);
    expect(sessionBlocks().size).toBe(0);
  });
});

describe('what this page lifetime knows is blocked, and since when (knownBlocks)', () => {
  const VIEWER = 'viewer-a';
  const W = LAST_CLEARANCE_MAX_AGE_MS;
  beforeEach(() => { adoptSessionBlocksViewer(VIEWER); });

  it('keeps the latest time an answer named each account; an answer that names nobody, or names it earlier, changes nothing', () => {
    noteBlocked(VIEWER, ['uX'], 1_000);
    const record = knownBlocks(VIEWER);
    noteBlocked(VIEWER, [], 5_000);
    noteBlocked(VIEWER, ['uX'], 500);
    expect(knownBlocks(VIEWER)).toBe(record);
    noteBlocked(VIEWER, ['uX', 'uY'], 2_000);
    expect([...knownBlocks(VIEWER)]).toEqual([['uX', 2_000], ['uY', 2_000]]);
  });

  it('belongs to the adopted account: another sees none of it, and an answer for another — even one naming nobody — never touches it', () => {
    noteBlocked(VIEWER, ['uX'], 1_000);
    expect(knownBlocks('viewer-b').size).toBe(0);
    expect(knownBlocks(null).size).toBe(0);
    noteBlocked('viewer-b', [], 2_000);
    noteBlocked('viewer-b', ['uZ'], 2_000);
    expect([...knownBlocks(VIEWER)]).toEqual([['uX', 1_000]]);
    expect(knownBlocks('viewer-b').size).toBe(0);
  });

  it('round 8: a late answer of the account that signed out never wipes the next account\'s record', () => {
    clearSessionBlocks(); // A signs out, B signs in; B's first seed names uX
    adoptSessionBlocksViewer('viewer-b');
    noteBlocked('viewer-b', ['uX'], 2_000);
    noteBlocked(VIEWER, [], 3_000); // A's check, asked before the switch, lands now
    expect([...knownBlocks('viewer-b')]).toEqual([['uX', 2_000]]);
    // Adopting the same account again keeps it; adopting another starts with nothing.
    adoptSessionBlocksViewer('viewer-b');
    expect(knownBlocks('viewer-b').size).toBe(1);
    adoptSessionBlocksViewer(VIEWER);
    expect(knownBlocks(VIEWER).size).toBe(0);
  });

  it('round 8: a block or an unblock answered after another account was adopted is dropped — it is not theirs', async () => {
    const blocking = blockUser('uX');
    clearSessionBlocks();
    adoptSessionBlocksViewer('viewer-b');
    await blocking;
    expect(sessionBlocks().size).toBe(0);
    expect(knownBlocks('viewer-b').size).toBe(0);
    // … but it is stored for the account that made it (round 9): signed in again, it takes it up.
    const storedAfterBlock = JSON.parse(window.localStorage.getItem('himmih.session.blocks') ?? '[]') as Array<{ viewerId: string; id: string }>;
    expect(storedAfterBlock.map((entry) => `${entry.viewerId}:${entry.id}`)).toEqual([`${VIEWER}:uX`]);
  });

  it('round 9: an unblock answered after another account was adopted takes the stored entry of the account that made it off the device, and only that', async () => {
    // An unblock of uY that A started before the switch does not undo B's own block of uY — and it
    // does take A's own stored entry off the device (round 9).
    clearSessionBlocks();
    adoptSessionBlocksViewer(VIEWER);
    const unblocking = unblockUser('uY');
    clearSessionBlocks();
    const until = Date.now() + 10_000;
    window.localStorage.setItem('himmih.session.blocks', JSON.stringify([
      { viewerId: VIEWER, id: 'uY', until }, { viewerId: 'viewer-b', id: 'uY', until },
    ]));
    adoptSessionBlocksViewer('viewer-b');
    expect([...sessionBlocks()]).toEqual(['uY']);
    await unblocking;
    expect([...sessionBlocks()]).toEqual(['uY']);
    expect(window.localStorage.getItem('himmih.session.blocks')).toBe(JSON.stringify([{ viewerId: 'viewer-b', id: 'uY', until }]));
  });

  it('dates an answer by when its question left; an answer of unknown date is as old as can be', () => {
    const answer = new Set(['uX']);
    expect(datedAnswer(answer, 1_234)).toBe(answer);
    expect(answerAskedAt(answer)).toBe(1_234);
    expect(answerAskedAt(new Set())).toBe(0);
  });

  it('is forgotten with the rest of the session (sign-out, account switch)', () => {
    noteBlocked(VIEWER, ['uX'], 1_000);
    clearSessionBlocks();
    expect(knownBlocks(VIEWER).size).toBe(0);
  });

  it('notes what this session blocks, in the same notification', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    adoptSessionBlocksViewer(VIEWER);
    const listener = vi.fn();
    const leave = subscribeSessionBlocks(listener);
    await blockUser('uX');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(knownBlocks(VIEWER).get('uX')).toBe(Date.now());
    // An unblock lets go of the session block, not of the record: it lapses with time.
    await unblockUser('uX');
    expect(knownBlocks(VIEWER).has('uX')).toBe(true);
    leave();
  });

  it('an entry counts for LAST_CLEARANCE_MAX_AGE_MS, and against any answer given before it for as long as it is kept', () => {
    const known = new Map([['uX', 10_000], ['uY', 20_000]]);
    // Drawing from no answer (Infinity): the window alone.
    expect(knownBlockedAt(known, Number.POSITIVE_INFINITY, 10_000 + W - 1)).toEqual({ blocked: ['uX', 'uY'], lapsesAt: 10_000 + W });
    expect(knownBlockedAt(known, Number.POSITIVE_INFINITY, 10_000 + W)).toEqual({ blocked: ['uY'], lapsesAt: 20_000 + W });
    expect(knownBlockedAt(known, Number.POSITIVE_INFINITY, 20_000 + W)).toEqual({ blocked: [], lapsesAt: null });
    // Drawing from an answer given at 15 s: uY was named after it — it counts however long ago.
    expect(knownBlockedAt(known, 15_000, 20_000 + 10 * W)).toEqual({ blocked: ['uY'], lapsesAt: null });
    // … and at it (the same answer) too.
    expect(knownBlockedAt(known, 20_000, 20_000 + 10 * W).blocked).toEqual(['uY']);
    // An answer given after both: only the window.
    expect(knownBlockedAt(known, 30_000, 20_000 + W - 1)).toEqual({ blocked: ['uY'], lapsesAt: 20_000 + W });
  });
});
