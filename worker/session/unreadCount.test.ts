import { describe, expect, it, vi } from 'vitest';
import { handleSessionUnreadCountGet, handleSessionUnreadCountPost } from './unreadCount';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function deps(overrides: Record<string, unknown> = {}) {
  const sent: unknown[] = [];
  return {
    sent,
    env: {
      UNREAD_COUNTER_PIPELINE: 'on',
      UNREAD_COUNTER_QUEUE: {
        send: vi.fn(async (body: unknown) => { sent.push(body); }),
      },
      ...overrides,
    },
    deps: {
      getBearerToken: () => 'jwt',
      getUserId: async () => USER,
      readBoundedJson: async (request: Request) => request.json(),
      json: (data: unknown, status = 200) =>
        new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } }),
    },
  };
}

describe('GET /api/session/unread-count', () => {
  it('returns zeros when Redis has no keys', async () => {
    const h = deps({
      REDIS: {
        get: vi.fn(async () => null),
      },
    });
    const res = await handleSessionUnreadCountGet(
      new Request('https://immitrip.com/api/session/unread-count'),
      h.env as never,
      h.deps as never,
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ messages: 0, notifications: 0 });
  });
});

describe('POST /api/session/unread-count', () => {
  it('enqueues absolute sets for messages and notifications', async () => {
    const h = deps();
    const res = await handleSessionUnreadCountPost(
      new Request('https://immitrip.com/api/session/unread-count', {
        method: 'POST',
        body: JSON.stringify({ messages: 3, notifications: 0 }),
      }),
      h.env as never,
      h.deps as never,
    );
    expect(res.status).toBe(200);
    expect(h.sent).toHaveLength(2);
    expect(h.sent[0]).toMatchObject({ kind: 'unread.set', channel: 'messages', value: 3, userId: USER });
    expect(h.sent[1]).toMatchObject({ kind: 'unread.set', channel: 'notifications', value: 0, userId: USER });
  });

  it('404 while the pipeline is off', async () => {
    const h = deps({ UNREAD_COUNTER_PIPELINE: 'off' });
    const res = await handleSessionUnreadCountPost(
      new Request('https://immitrip.com/api/session/unread-count', {
        method: 'POST',
        body: JSON.stringify({ messages: 1 }),
      }),
      h.env as never,
      h.deps as never,
    );
    expect(res.status).toBe(404);
    expect(h.sent).toHaveLength(0);
  });
});
