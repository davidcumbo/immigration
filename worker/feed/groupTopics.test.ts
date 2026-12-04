import { describe, expect, it, vi } from 'vitest';
import {
  FEED_GROUP_TOPICS_RPC,
  GROUP_TOPICS_FEED_ROUTE,
  handleGroupTopicsFeed,
  normalizeGroupTopicRows,
  parseGroupTopicsLimit,
  type GroupTopicsDeps,
} from './groupTopics';

const USER = '11111111-1111-4111-8111-111111111111';
const TOPIC = '22222222-2222-4222-8222-222222222222';
const GROUP = '33333333-3333-4333-8333-333333333333';

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function deps(overrides: Partial<GroupTopicsDeps> = {}): GroupTopicsDeps {
  return {
    getBearerToken: () => 'tok',
    getUserId: async () => USER,
    allowRateLimit: async () => true,
    callUserRpc: async () => ({ ok: true, status: 200, data: { items: [] } }),
    json,
    ...overrides,
  };
}

describe('group topics feed route', () => {
  it('exposes the canonical path', () => {
    expect(GROUP_TOPICS_FEED_ROUTE).toBe('/api/feed/group-topics');
    expect(FEED_GROUP_TOPICS_RPC).toBe('feed_group_topics');
  });

  it('clamps the limit', () => {
    expect(parseGroupTopicsLimit(new URL('https://x/?limit=0'))).toBe(1);
    expect(parseGroupTopicsLimit(new URL('https://x/?limit=99'))).toBe(24);
    expect(parseGroupTopicsLimit(new URL('https://x/'))).toBe(12);
  });

  it('drops expired and malformed rows', () => {
    const rows = normalizeGroupTopicRows({
      items: [
        {
          id: TOPIC,
          name: 'Visa tips',
          color: '#1d9bf0',
          group_id: GROUP,
          group_name: 'Lisboa',
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
          created_at: new Date().toISOString(),
          is_member: true,
        },
        {
          id: 'not-a-uuid',
          name: 'Bad',
          color: '#ff0000',
          group_id: GROUP,
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        },
        {
          id: '44444444-4444-4444-8444-444444444444',
          name: 'Gone',
          color: 'red',
          group_id: GROUP,
          expires_at: new Date(Date.now() - 1000).toISOString(),
        },
      ],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.color).toBe('#1d9bf0');
    expect(rows[0]?.group_name).toBe('Lisboa');
    expect(rows[0]?.participant_avatars).toEqual([]);
    expect(rows[0]?.participant_count).toBe(0);
  });

  it('keeps mutual-companion participant avatars (capped, safe hrefs only)', () => {
    const rows = normalizeGroupTopicRows({
      items: [{
        id: TOPIC,
        name: 'Visa tips',
        color: '#1d9bf0',
        group_id: GROUP,
        group_name: 'Lisboa',
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
        participant_avatars: ['/a.webp', 'javascript:alert(1)', 'https://cdn.example/b.webp', '/c.webp', '/d.webp'],
        participant_count: 9,
      }],
    });
    expect(rows[0]?.participant_avatars).toEqual(['/a.webp', 'https://cdn.example/b.webp', '/c.webp']);
    expect(rows[0]?.participant_count).toBe(9);
  });

  it('refuses a missing session', async () => {
    const response = await handleGroupTopicsFeed(
      new Request('https://immitrip.com/api/feed/group-topics'),
      new URL('https://immitrip.com/api/feed/group-topics'),
      deps({ getUserId: async () => null }),
    );
    expect(response.status).toBe(401);
  });

  it('soft-empties when the RPC is unavailable', async () => {
    const response = await handleGroupTopicsFeed(
      new Request('https://immitrip.com/api/feed/group-topics'),
      new URL('https://immitrip.com/api/feed/group-topics'),
      deps({ callUserRpc: async () => ({ ok: false, status: 404, data: null }) }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ items: [] });
  });

  it('returns normalized items from the RPC', async () => {
    const callUserRpc = vi.fn(async () => ({
      ok: true,
      status: 200,
      data: {
        items: [{
          id: TOPIC,
          name: '  Housing  ',
          color: '#ABCDEF',
          group_id: GROUP,
          group_name: 'Porto',
          expires_at: new Date(Date.now() + 86_400_000).toISOString(),
          created_at: '2026-12-01T00:00:00Z',
          is_member: false,
        }],
      },
    }));
    const response = await handleGroupTopicsFeed(
      new Request('https://immitrip.com/api/feed/group-topics'),
      new URL('https://immitrip.com/api/feed/group-topics?limit=8'),
      deps({ callUserRpc }),
    );
    expect(response.status).toBe(200);
    expect(callUserRpc).toHaveBeenCalledWith(FEED_GROUP_TOPICS_RPC, { p_limit: 8 }, 'tok');
    const body = await response.json() as { items: Array<{ name: string; color: string }> };
    expect(body.items[0]?.name).toBe('Housing');
    expect(body.items[0]?.color).toBe('#abcdef');
  });
});
