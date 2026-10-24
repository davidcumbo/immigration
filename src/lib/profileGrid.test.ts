import { describe, expect, it } from 'vitest';
import { newestFirst } from './profileGrid';

describe('newestFirst — reposted posts and Shorts in one grid', () => {
  it('interleaves the lists by repost date, newest first', () => {
    const posts = [{ id: 'p2', at: '2026-10-20T10:00:00Z' }, { id: 'p1', at: '2026-10-01T10:00:00Z' }];
    const shorts = [{ id: 's1', at: '2026-10-22T10:00:00Z' }, { id: 's0', at: '2026-09-01T10:00:00Z' }];
    expect(newestFirst(posts, shorts).map((tile) => tile.id)).toEqual(['s1', 'p2', 'p1', 's0']);
  });

  it('puts a tile with no date last, and keeps equal dates in their order', () => {
    const tiles = newestFirst(
      [{ id: 'a', at: '2026-10-01T00:00:00Z' }, { id: 'none', at: '' }],
      [{ id: 'b', at: '2026-10-01T00:00:00Z' }],
    );
    expect(tiles.map((tile) => tile.id)).toEqual(['a', 'b', 'none']);
  });
});
