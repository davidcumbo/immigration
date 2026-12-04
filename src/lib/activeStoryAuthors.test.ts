import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchActiveStoryAuthors } from './activeStoryAuthors';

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

describe('fetchActiveStoryAuthors', () => {
  it('returns author rows from the Worker', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            authors: [
              { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', storyIds: ['11111111-1111-4111-8111-111111111111'] },
              { id: 'bad', storyIds: [] },
              { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', storyIds: ['not-id', '22222222-2222-4222-8222-222222222222'] },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );
    await expect(fetchActiveStoryAuthors()).resolves.toEqual([
      { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', storyIds: ['11111111-1111-4111-8111-111111111111'] },
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        storyIds: ['not-id', '22222222-2222-4222-8222-222222222222'],
      },
    ]);
  });

  it('soft-empties on HTTP failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('no', { status: 500 })));
    await expect(fetchActiveStoryAuthors()).resolves.toEqual([]);
  });
});
