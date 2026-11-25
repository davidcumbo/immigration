import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchSimilarToSeed,
  openSimilarAfterAccompany,
  subscribeSimilarAfterAccompany,
} from './similarAfterAccompany';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('similarAfterAccompany bus', () => {
  it('notifies every subscriber when accompany opens the rail', () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = subscribeSimilarAfterAccompany(a);
    const offB = subscribeSimilarAfterAccompany(b);
    openSimilarAfterAccompany({ id: 'seed-1', name: 'Ana' });
    expect(a).toHaveBeenCalledWith({ id: 'seed-1', name: 'Ana' });
    expect(b).toHaveBeenCalledWith({ id: 'seed-1', name: 'Ana' });
    offA();
    offB();
  });

  it('ignores an empty seed id', () => {
    const listen = vi.fn();
    const off = subscribeSimilarAfterAccompany(listen);
    openSimilarAfterAccompany({ id: '' });
    expect(listen).not.toHaveBeenCalled();
    off();
  });
});

describe('fetchSimilarToSeed', () => {
  it('returns [] on a non-ok Worker answer (soft-empty)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 503 })));
    await expect(fetchSimilarToSeed('seed', 'tok', 'viewer')).resolves.toEqual([]);
  });

  it('normalises Worker items for the rail', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      seed: 'seed',
      items: [
        { id: 'viewer', score: 1, reason: 'same_city', display: { fullName: 'Self' } },
        { id: 'other', score: 2, reason: 'mutual_companions', display: { fullName: 'Bia', avatarUrl: '/a.jpg' } },
      ],
    })));
    await expect(fetchSimilarToSeed('seed', 'tok', 'viewer')).resolves.toEqual([
      { id: 'other', name: 'Bia', avatarUrl: '/a.jpg', reason: 'mutual_companions' },
    ]);
  });
});
