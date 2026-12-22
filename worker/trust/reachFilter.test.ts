import { describe, expect, it, vi } from 'vitest';

const readContentReach = vi.fn();
vi.mock('./reach', () => ({
  readContentReach: (...args: unknown[]) => readContentReach(...args),
}));

import { dropLimitedReach, filterHomeLimitedReach } from './reachFilter';

describe('dropLimitedReach', () => {
  it('hides a limited item from everyone except its author', async () => {
    readContentReach.mockImplementation(async (_env, id: string) => (id === 'limited' ? 0.1 : null));
    const items = [
      { id: 'open', author_id: 'other' },
      { id: 'limited', author_id: 'author' },
    ];
    const viewer = await dropLimitedReach(items, 'viewer', (item) => item.author_id, {} as never);
    expect(viewer.map((item) => item.id)).toEqual(['open']);
    const author = await dropLimitedReach(items, 'author', (item) => item.author_id, {} as never);
    expect(author.map((item) => item.id)).toEqual(['open', 'limited']);
  });

  it('keeps an item when the reach mirror has no answer', async () => {
    readContentReach.mockResolvedValue(null);
    const items = [{ id: 'unknown', author_id: 'other' }];
    const kept = await dropLimitedReach(items, 'viewer', (item) => item.author_id, {} as never);
    expect(kept).toEqual(items);
  });

  it('drops a limited Home post and its place in the order', async () => {
    readContentReach.mockImplementation(async (_env, id: string) => (id === 'p-limited' ? 0.1 : null));
    const payload = {
      cursor: null,
      page: {
        posts: [
          { id: 'p-open', author_id: 'other' },
          { id: 'p-limited', author_id: 'author' },
        ],
        turismo: [],
        events: [],
        help: [],
      },
      overlay: { stamped: [], reposted: [], saved: [], blocked: [], order: ['p-open', 'p-limited'], story_order: [] },
      stories: [],
      shorts: { rows: [], tokens: {}, ttl: 60 },
      reasons: {},
      personalized: false,
      generatedAt: '2026-12-22T00:00:00Z',
    };
    const filtered = await filterHomeLimitedReach(payload as never, 'viewer', {} as never);
    expect(filtered.page.posts.map((post) => post.id)).toEqual(['p-open']);
    expect(filtered.overlay.order).toEqual(['p-open']);
  });
});
