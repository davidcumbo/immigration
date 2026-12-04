import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearSimilarAfterAccompany,
  fetchSimilarToSeed,
  openSimilarAfterAccompany,
  SIMILAR_AFTER_REVEAL_MS,
  subscribeSimilarAfterAccompany,
} from './similarAfterAccompany';

const fetchRecommendations = vi.hoisted(() => vi.fn(async () => ({ surface: 'people', personalized: true, items: [] as unknown[] })));

vi.mock('./recommendations/client', () => ({
  fetchRecommendations: (...args: unknown[]) => fetchRecommendations(...(args as [])),
}));

afterEach(() => {
  clearSimilarAfterAccompany();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchRecommendations.mockReset();
  fetchRecommendations.mockResolvedValue({ surface: 'people', personalized: true, items: [] });
});

describe('similarAfterAccompany bus', () => {
  it('notifies subscribers only after the toast reveal delay', () => {
    vi.useFakeTimers();
    const a = vi.fn();
    const b = vi.fn();
    const offA = subscribeSimilarAfterAccompany(a);
    const offB = subscribeSimilarAfterAccompany(b);
    openSimilarAfterAccompany({ id: 'seed-1', name: 'Ana' });
    expect(a).not.toHaveBeenCalled();
    expect(b).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SIMILAR_AFTER_REVEAL_MS - 1);
    expect(a).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(a).toHaveBeenCalledWith({ id: 'seed-1', name: 'Ana' });
    expect(b).toHaveBeenCalledWith({ id: 'seed-1', name: 'Ana' });
    offA();
    offB();
  });

  it('replays the revealed seed to a late subscriber (lazy App host)', () => {
    vi.useFakeTimers();
    openSimilarAfterAccompany({ id: 'seed-late', name: 'Bia' });
    const early = vi.fn();
    const offEarly = subscribeSimilarAfterAccompany(early);
    expect(early).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SIMILAR_AFTER_REVEAL_MS);
    expect(early).toHaveBeenCalledWith({ id: 'seed-late', name: 'Bia' });
    offEarly();

    const late = vi.fn();
    const offLate = subscribeSimilarAfterAccompany(late);
    expect(late).toHaveBeenCalledWith({ id: 'seed-late', name: 'Bia' });
    offLate();
  });

  it('does not replay a pending seed before the toast delay finishes', () => {
    vi.useFakeTimers();
    openSimilarAfterAccompany({ id: 'seed-pending', name: 'Ana' });
    const listen = vi.fn();
    const off = subscribeSimilarAfterAccompany(listen);
    expect(listen).not.toHaveBeenCalled();
    off();
  });

  it('ignores an empty seed id', () => {
    const listen = vi.fn();
    const off = subscribeSimilarAfterAccompany(listen);
    openSimilarAfterAccompany({ id: '' });
    expect(listen).not.toHaveBeenCalled();
    off();
  });

  it('immediate option publishes without waiting for the toast delay', () => {
    const listen = vi.fn();
    const off = subscribeSimilarAfterAccompany(listen);
    openSimilarAfterAccompany({ id: 'seed-now', name: 'Ana' }, { immediate: true });
    expect(listen).toHaveBeenCalledWith({ id: 'seed-now', name: 'Ana' });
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
    await expect(fetchSimilarToSeed('seed', 'tok', 'viewer')).resolves.toMatchObject([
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
    await expect(fetchSimilarToSeed('seed', 'tok', 'viewer')).resolves.toMatchObject([
      { id: 'other', name: 'Bia', avatarUrl: '/a.jpg', reason: 'mutual_companions' },
    ]);
    expect(fetchRecommendations).not.toHaveBeenCalled();
  });

  it('reuses the toast-delay prefetch for the same seed', async () => {
    const fetchMock = vi.fn(async () => Response.json({
      seed: 'seed',
      items: [
        { id: 'other', score: 2, reason: 'mutual_companions', display: { fullName: 'Bia', avatarUrl: '/a.jpg' } },
      ],
    }));
    vi.stubGlobal('fetch', fetchMock);
    openSimilarAfterAccompany(
      { id: 'seed', name: 'Ana' },
      { accessToken: 'tok', viewerId: 'viewer' },
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await expect(fetchSimilarToSeed('seed', 'tok', 'viewer')).resolves.toMatchObject([
      { id: 'other', name: 'Bia', avatarUrl: '/a.jpg', reason: 'mutual_companions' },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
