import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

vi.mock('./supabase', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: { access_token: 'user-token' } } })),
    },
  },
}));

vi.mock('./platform', () => ({
  platformUrl: (path: string) => path,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('fetchGroupStories', () => {
  it('asks the Worker with the group id and keeps only story rows', async () => {
    const { fetchGroupStories } = await import('./groupStoriesClient');
    const fetchSpy = vi.fn(async () => new Response(JSON.stringify({
      stories: [
        { id: 's1', user_id: 'u1', media_url: '/a.webp', media_type: 'image', full_name: 'Ana' },
        { id: 'bad' },
      ],
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchSpy);

    const rows = await fetchGroupStories('33333333-3333-4333-8333-333333333333', 8);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const call = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(String(call[0])).toBe('/api/groups/stories?id=33333333-3333-4333-8333-333333333333&limit=8');
    expect(call[1].headers).toMatchObject({ Authorization: 'Bearer user-token' });
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe('s1');
  });

  it('returns an empty list when the Worker refuses', async () => {
    const { fetchGroupStories } = await import('./groupStoriesClient');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 503 })));
    expect(await fetchGroupStories('33333333-3333-4333-8333-333333333333')).toEqual([]);
  });
});

describe('the group cover stories wiring', () => {
  const PAGE = readSource('src/pages/ChatGroupPage.tsx');

  it('loads a deferred fila through the Worker and opens via openStory', () => {
    expect(PAGE).toContain("from '../lib/groupStoriesClient'");
    expect(PAGE).toContain('fetchGroupStories');
    expect(PAGE).toContain('requestIdleCallback');
    expect(PAGE).toContain('group-cover-fila');
    expect(PAGE).toContain('openStory');
    expect(PAGE).not.toContain('<PostCarousel');
    expect(PAGE).not.toContain('<StoryLightbox');
    expect(PAGE).not.toContain("rpc('group_stories_page'");
  });
});
