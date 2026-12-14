import { beforeEach, describe, expect, it, vi } from 'vitest';

const fetchViralShorts = vi.fn();
const fetchBrowseFeed = vi.fn();

vi.mock('./shortsClient', () => ({
  fetchViralShorts: (...args: unknown[]) => fetchViralShorts(...args),
  fetchBrowseFeed: (...args: unknown[]) => fetchBrowseFeed(...args),
}));

import { loadViralShortsRow, preferFullerViralShortsSeed } from './viralShortsRowFill';
import type { ShortFeedItem } from './shortsClient';

function short(id: string, author = 'a'): ShortFeedItem {
  return {
    id,
    business_page_id: 'b',
    page_name: 'Page',
    page_logo_url: null,
    page_category: null,
    page_public_id: null,
    author_user_id: author,
    caption: null,
    category: null,
    language: null,
    duration_seconds: 1,
    width: 1,
    height: 1,
    aspect_ratio: 1,
    playback_type: 'mp4',
    video_path: 'v',
    master_manifest_path: null,
    poster_path: 'p',
    thumbnail_path: null,
    likes_count: 0,
    comments_count: 0,
    shares_count: 0,
    saves_count: 0,
    views_count: 0,
    is_sponsored: false,
    published_at: null,
    viewer_liked: false,
    viewer_saved: false,
    viewer_following: false,
    score: 0,
  };
}

describe('loadViralShortsRow', () => {
  beforeEach(() => {
    fetchViralShorts.mockReset();
    fetchBrowseFeed.mockReset();
  });

  it('returns viral as-is when it already fills the limit', async () => {
    const viral = Array.from({ length: 10 }, (_, i) => short(`v${i}`));
    fetchViralShorts.mockResolvedValue(viral);
    await expect(loadViralShortsRow(10, [])).resolves.toEqual(viral);
    expect(fetchBrowseFeed).not.toHaveBeenCalled();
  });

  it('backfills from browse when the viral window is thin', async () => {
    fetchViralShorts.mockResolvedValue([short('v1'), short('v2')]);
    fetchBrowseFeed.mockResolvedValue([
      short('v1'),
      short('b1'),
      short('b2'),
      short('b3'),
      short('b4'),
      short('b5'),
      short('b6'),
      short('b7'),
      short('b8'),
      short('b9'),
      short('b10'),
    ]);
    const rows = await loadViralShortsRow(10, []);
    expect(rows.map((row) => row.id)).toEqual([
      'v1', 'v2', 'b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8',
    ]);
    expect(fetchBrowseFeed).toHaveBeenCalledOnce();
  });

  it('skips exclude ids when backfilling', async () => {
    fetchViralShorts.mockResolvedValue([short('v1')]);
    fetchBrowseFeed.mockResolvedValue([short('x1'), short('b1'), short('b2')]);
    const rows = await loadViralShortsRow(3, ['x1']);
    expect(rows.map((row) => row.id)).toEqual(['v1', 'b1', 'b2']);
  });
});

describe('preferFullerViralShortsSeed', () => {
  it('keeps a fuller previous strip when the incoming seed is thin (10 → 2)', () => {
    const previous = Array.from({ length: 10 }, (_, i) => short(`p${i}`));
    const incoming = [short('a'), short('b')];
    expect(preferFullerViralShortsSeed(previous, incoming)).toBe(previous);
  });

  it('takes a near-full page seed even when the strip already holds ten (block filter)', () => {
    const previous = Array.from({ length: 10 }, (_, i) => short(`v${i}`));
    const incoming = Array.from({ length: 9 }, (_, i) => short(`p${i}`));
    expect(preferFullerViralShortsSeed(previous, incoming)).toBe(incoming);
  });

  it('takes the incoming seed when it is fuller than what was held', () => {
    const previous = [short('a'), short('b')];
    const incoming = Array.from({ length: 10 }, (_, i) => short(`n${i}`));
    expect(preferFullerViralShortsSeed(previous, incoming)).toBe(incoming);
  });

  it('keeps previous when the incoming seed is empty', () => {
    const previous = [short('a'), short('b')];
    expect(preferFullerViralShortsSeed(previous, [])).toBe(previous);
  });
});

