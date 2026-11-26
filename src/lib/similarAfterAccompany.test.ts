import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearSimilarAfterAccompany,
  fetchSimilarToSeed,
  openSimilarAfterAccompany,
  subscribeSimilarAfterAccompany,
} from './similarAfterAccompany';

const fetchRecommendations = vi.hoisted(() => vi.fn(async () => ({ surface: 'people', personalized: true, items: [] as unknown[] })));

vi.mock('./recommendations/client', () => ({
  fetchRecommendations: (...args: unknown[]) => fetchRecommendations(...args),
}));

afterEach(() => {
  clearSimilarAfterAccompany();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchRecommendations.mockReset();
  fetchRecommendations.mockResolvedValue({ surface: 'people', personalized: true, items: [] });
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

  it('replays the buffered seed to a late subscriber (lazy App host)', () => {
    openSimilarAfterAccompany({ id: 'seed-late', name: 'Bia' });
    const listen = vi.fn();
    const off = subscribeSimilarAfterAccompany(listen);
    expect(listen).toHaveBeenCalledWith({ id: 'seed-late', name: 'Bia' });
    off();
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
  it('falls back to people recommendations when the Worker answers empty', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ seed: 'seed', items: [] })));
    fetchRecommendations.mockResolvedValueOnce({
      surface: 'people',
      personalized: true,
      items: [
        { id: 'seed', score: 9, reason: 'same_city', display: { fullName: 'Seed' } },
        { id: 'other', score: 2, reason: 'mutual_companions', display: { fullName: 'Bia', avatarUrl: '/a.jpg' } },
      ],
    });
    await expect(fetchSimilarToSeed('seed', 'tok', 'viewer')).resolves.toEqual([
      { id: 'other', name: 'Bia', avatarUrl: '/a.jpg', reason: 'mutual_companions' },
    ]);
  });

  it('returns Worker items when present', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      seed: 'seed',
      items: [
        { id: 'other', score: 2, reason: 'mutual_companions', display: { fullName: 'Bia', avatarUrl: '/a.jpg' } },
      ],
    })));
    await expect(fetchSimilarToSeed('seed', 'tok', 'viewer')).resolves.toEqual([
      { id: 'other', name: 'Bia', avatarUrl: '/a.jpg', reason: 'mutual_companions' },
    ]);
    expect(fetchRecommendations).not.toHaveBeenCalled();
  });
});
