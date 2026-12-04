import { beforeEach, describe, expect, it, vi } from 'vitest';

const callUserRpc = vi.fn();

vi.mock('../supabaseRpc', () => ({
  callUserRpc: (...args: unknown[]) => callUserRpc(...args),
}));

import {
  handleProfileStories,
  isProfileStoriesPage,
  parseProfileStoriesQuery,
  PROFILE_STORIES_ROUTE,
} from './stories';

const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon' };

beforeEach(() => {
  callUserRpc.mockReset();
});

describe('parseProfileStoriesQuery', () => {
  it('accepts a user id and bounded limit', () => {
    const url = new URL(`https://example.test${PROFILE_STORIES_ROUTE}?id=AAAAAAAA-aaaa-4aaa-8aaa-aaaaaaaaaaaa&limit=8`);
    expect(parseProfileStoriesQuery(url)).toEqual({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      limit: 8,
    });
  });

  it('refuses a bad id or limit', () => {
    expect(parseProfileStoriesQuery(new URL(`https://example.test${PROFILE_STORIES_ROUTE}?id=nope`))).toBeNull();
    expect(parseProfileStoriesQuery(new URL(
      `https://example.test${PROFILE_STORIES_ROUTE}?id=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa&limit=99`,
    ))).toBeNull();
  });
});

describe('isProfileStoriesPage', () => {
  it('accepts slim story rows only', () => {
    expect(isProfileStoriesPage([
      { id: '1', user_id: 'a', media_url: 'https://cdn.example/a.jpg' },
    ])).toBe(true);
    expect(isProfileStoriesPage([{ id: 1 }])).toBe(false);
  });
});

describe('handleProfileStories', () => {
  it('returns stories from profile_stories_page', async () => {
    callUserRpc.mockResolvedValue({
      ok: true,
      status: 200,
      data: [{
        id: '11111111-1111-4111-8111-111111111111',
        user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        media_url: 'https://cdn.example/a.jpg',
      }],
    });
    const json = vi.fn((body: unknown, status = 200, headers?: Record<string, string>) =>
      new Response(JSON.stringify(body), { status, headers }),
    );
    const response = await handleProfileStories(
      new Request(`https://example.test${PROFILE_STORIES_ROUTE}?id=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`),
      new URL(`https://example.test${PROFILE_STORIES_ROUTE}?id=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa`),
      env,
      {
        getBearerToken: () => 'tok',
        getUserId: async () => 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        allowRateLimit: async () => true,
        json,
      },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      stories: [{
        id: '11111111-1111-4111-8111-111111111111',
        user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        media_url: 'https://cdn.example/a.jpg',
      }],
    });
    expect(callUserRpc).toHaveBeenCalledWith(
      'profile_stories_page',
      { p_user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', p_limit: 12 },
      'tok',
      env,
    );
  });
});
