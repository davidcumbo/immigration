import { describe, expect, it, vi } from 'vitest';
import { POST_VIEWS_ROUTE, handlePostViews, parsePostViewIds } from './postViews';

describe('parsePostViewIds', () => {
  it('keeps unique valid ids and drops the rest', () => {
    expect(parsePostViewIds([
      '11111111-1111-4111-8111-111111111111',
      'not-a-uuid',
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
      3,
      null,
    ])).toEqual([
      '11111111-1111-4111-8111-111111111111',
      '22222222-2222-4222-8222-222222222222',
    ]);
  });
});

describe('handlePostViews', () => {
  it('records a batch through the viewer RPC', async () => {
    const callUserRpc = vi.fn(async () => ({ ok: true, status: 200, data: 2 }));
    const response = await handlePostViews(
      new Request('https://immitrip.com/api/posts/views', {
        method: 'POST',
        headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'] }),
      }),
      {
        getBearerToken: () => 't',
        getUserId: async () => 'viewer',
        allowRateLimit: async () => true,
        callUserRpc,
        json: (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }),
        readBoundedJson: async (req) => req.json(),
      },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ recorded: 2 });
    expect(callUserRpc).toHaveBeenCalledWith(
      'record_post_views_batch',
      { p_ids: ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'] },
      't',
    );
  });

  it('refuses a missing session', async () => {
    const response = await handlePostViews(
      new Request('https://immitrip.com/api/posts/views', { method: 'POST' }),
      {
        getBearerToken: () => null,
        getUserId: async () => null,
        allowRateLimit: async () => true,
        callUserRpc: vi.fn(),
        json: (body, status = 200) => new Response(JSON.stringify(body), { status }),
        readBoundedJson: async () => ({}),
      },
    );
    expect(response.status).toBe(401);
  });
});

describe('POST_VIEWS_ROUTE', () => {
  it('is the posts views path', () => {
    expect(POST_VIEWS_ROUTE).toBe('/api/posts/views');
  });
});
