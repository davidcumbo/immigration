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

import { fetchBlockedAmong } from './blocking';

beforeEach(() => {
  rpc.answer = { data: [], error: null };
  rpc.throws = false;
  rpc.calls = [];
});

describe('fetchBlockedAmong', () => {
  it('asks once about the distinct ids and returns the blocked ones', async () => {
    rpc.answer = { data: ['u2'], error: null };
    await expect(fetchBlockedAmong(['u1', 'u2', 'u1', null], { failClosed: true })).resolves.toEqual(new Set(['u2']));
    expect(rpc.calls).toEqual([{ name: 'rec_blocked_among', args: { p_ids: ['u1', 'u2'] } }]);
  });

  it('with failClosed, an empty list is a real answer: nobody among them is blocked', async () => {
    rpc.answer = { data: [], error: null };
    await expect(fetchBlockedAmong(['u1', 'u2'], { failClosed: true })).resolves.toEqual(new Set());
  });

  it('asks nothing for no ids', async () => {
    await expect(fetchBlockedAmong([null, undefined], { failClosed: true })).resolves.toEqual(new Set());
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
});
