import { describe, expect, it, vi } from 'vitest';
import {
  collapseActiveAuthors,
  handleStoriesActiveAuthors,
  STORIES_ACTIVE_AUTHORS_ROUTE,
} from './storiesActiveAuthors';

describe('collapseActiveAuthors', () => {
  it('groups live story ids by author', () => {
    const authors = collapseActiveAuthors([
      { id: '11111111-1111-4111-8111-111111111111', user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
      { id: '22222222-2222-4222-8222-222222222222', user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
      { id: '33333333-3333-4333-8333-333333333333', user_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' },
      { id: 'not-a-uuid', user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
    ]);
    expect(authors).toEqual([
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        storyIds: [
          '11111111-1111-4111-8111-111111111111',
          '22222222-2222-4222-8222-222222222222',
        ],
      },
      {
        id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        storyIds: ['33333333-3333-4333-8333-333333333333'],
      },
    ]);
  });

  it('returns empty for a misshapen payload', () => {
    expect(collapseActiveAuthors(null)).toEqual([]);
    expect(collapseActiveAuthors({})).toEqual([]);
  });
});

describe('handleStoriesActiveAuthors', () => {
  it('requires a session', async () => {
    const json = vi.fn((body: unknown, status = 200) =>
      new Response(JSON.stringify(body), { status }),
    );
    const response = await handleStoriesActiveAuthors(
      new Request(`https://example.test${STORIES_ACTIVE_AUTHORS_ROUTE}`),
      {
        getBearerToken: () => null,
        getUserId: async () => null,
        allowRateLimit: async () => true,
        callUserRpc: async () => ({ ok: true, status: 200, data: [] }),
        json,
      },
    );
    expect(response.status).toBe(401);
  });

  it('returns collapsed authors from the stories pool', async () => {
    const json = vi.fn((body: unknown, status = 200, headers?: Record<string, string>) =>
      new Response(JSON.stringify(body), { status, headers }),
    );
    const response = await handleStoriesActiveAuthors(
      new Request(`https://example.test${STORIES_ACTIVE_AUTHORS_ROUTE}`),
      {
        getBearerToken: () => 'tok',
        getUserId: async () => 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        allowRateLimit: async () => true,
        callUserRpc: async () => ({
          ok: true,
          status: 200,
          data: [
            { id: '11111111-1111-4111-8111-111111111111', user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
          ],
        }),
        json,
      },
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      authors: [
        {
          id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          storyIds: ['11111111-1111-4111-8111-111111111111'],
        },
      ],
    });
  });
});
