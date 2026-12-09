import { describe, expect, it, vi } from 'vitest';
import { SESSION_UNREAD_COUNT_ROUTE, syncUnreadCounts } from './unreadCountSync';

describe('syncUnreadCounts', () => {
  it('POSTs absolute totals to the Worker', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));
    expect(await syncUnreadCounts('jwt', { messages: 4 }, { fetch })).toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
    const call = fetch.mock.calls[0] as unknown as [string, RequestInit];
    const [url, init] = call;
    expect(String(url)).toContain(SESSION_UNREAD_COUNT_ROUTE);
    expect(init).toMatchObject({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: 'Bearer jwt' }),
      body: JSON.stringify({ messages: 4 }),
    });
  });

  it('refuses a negative body without calling the network', async () => {
    const fetch = vi.fn();
    expect(await syncUnreadCounts('jwt', { messages: -1 }, { fetch })).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
});
