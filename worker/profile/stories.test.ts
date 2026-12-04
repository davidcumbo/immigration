import { beforeEach, describe, expect, it, vi } from 'vitest';

const callUserRpc = vi.fn();
const callUserSelect = vi.fn();

vi.mock('../supabaseRpc', () => ({
  callUserRpc: (...args: unknown[]) => callUserRpc(...args),
  callUserSelect: (...args: unknown[]) => callUserSelect(...args),
}));

import {
  handleProfileStories,
  isMissingRpc,
  isProfileStoriesPage,
  parseProfileStoriesQuery,
  PROFILE_STORIES_ROUTE,
} from './stories';

const env = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'anon' };
const story = {
  id: '11111111-1111-4111-8111-111111111111',
  user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  media_url: 'https://cdn.example/a.jpg',
};

beforeEach(() => {
  callUserRpc.mockReset();
  callUserSelect.mockReset();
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
    expect(isProfileStoriesPage([story])).toBe(true);
    expect(isProfileStoriesPage([{ id: 1 }])).toBe(false);
  });
});

describe('isMissingRpc', () => {
  it('detects PostgREST missing-function answers', () => {
    expect(isMissingRpc({ ok: false, status: 404, data: {} })).toBe(true);
    expect(isMissingRpc({ ok: false, status: 400, data: { code: 'PGRST202' } })).toBe(true);
    expect(isMissingRpc({ ok: true, status: 200, data: [] })).toBe(false);
  });
});

describe('handleProfileStories', () => {
  it('returns stories from profile_stories_page', async () => {
    callUserRpc.mockResolvedValue({ ok: true, status: 200, data: [story] });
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
    expect(await response.json()).toEqual({ stories: [story] });
    expect(callUserSelect).not.toHaveBeenCalled();
  });

  it('falls back to the turismo_posts table when the RPC is missing', async () => {
    callUserRpc.mockImplementation(async (fn: string) => {
      if (fn === 'profile_stories_page') {
        return { ok: false, status: 404, data: { code: 'PGRST202', message: 'Could not find the function' } };
      }
      if (fn === 'users_are_blocked') return { ok: true, status: 200, data: false };
      return { ok: false, status: 500, data: {} };
    });
    callUserSelect.mockResolvedValue({ ok: true, status: 200, data: [story] });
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
    expect(await response.json()).toEqual({ stories: [story] });
    expect(callUserSelect).toHaveBeenCalled();
  });

  it('returns an empty list when the viewer is blocked (REST path)', async () => {
    callUserRpc.mockImplementation(async (fn: string) => {
      if (fn === 'profile_stories_page') {
        return { ok: false, status: 404, data: { code: 'PGRST202' } };
      }
      if (fn === 'users_are_blocked') return { ok: true, status: 200, data: true };
      return { ok: false, status: 500, data: {} };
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
    expect(await response.json()).toEqual({ stories: [] });
    expect(callUserSelect).not.toHaveBeenCalled();
  });
});
