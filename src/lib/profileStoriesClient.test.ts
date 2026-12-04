import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchProfileStories } from './profileStoriesClient';

vi.mock('./freshAccessToken', () => ({
  freshAccessToken: vi.fn(async () => 'tok'),
}));
vi.mock('./platform', () => ({
  platformUrl: (path: string) => `https://example.test${path}`,
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('fetchProfileStories', () => {
  it('returns story rows from the Worker', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            stories: [
              { id: '11111111-1111-4111-8111-111111111111', user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', media_url: 'https://cdn.example/a.jpg' },
              { id: 'bad' },
            ],
          }),
          { status: 200 },
        ),
      ),
    );
    await expect(fetchProfileStories('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')).resolves.toEqual([
      { id: '11111111-1111-4111-8111-111111111111', user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', media_url: 'https://cdn.example/a.jpg' },
    ]);
  });

  it('soft-empties on HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 500 })));
    await expect(fetchProfileStories('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')).resolves.toEqual([]);
  });
});
