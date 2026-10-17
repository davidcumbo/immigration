import { beforeEach, describe, expect, it, vi } from 'vitest';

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

import {
  blockUser,
  clearSessionBlocks,
  fetchBlockedAmong,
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
