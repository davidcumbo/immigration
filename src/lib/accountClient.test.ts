import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { auth: { getSession: mocks.getSession } } }));

import { deleteMyAccount, fetchAccountExitHold } from './accountClient';

const fetchMock = vi.fn();
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  mocks.getSession.mockResolvedValue({ data: { session: { access_token: 'tok' } } });
});
afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  mocks.getSession.mockReset();
});

describe('deleteMyAccount', () => {
  it('posts the confirmation as the member and says deleted', async () => {
    fetchMock.mockResolvedValue(reply(200, { ok: true }));
    expect(await deleteMyAccount()).toBe('deleted');
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/account\/delete$/);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(init.body).toBe('{"confirm":true}');
  });

  it('says blocked for a specialist with confirmed services — and only for that refusal', async () => {
    fetchMock.mockResolvedValueOnce(reply(409, { code: 'CONFIRMED_SERVICES', count: 2, until: '2026-11-20T15:00:00.000Z' }));
    expect(await deleteMyAccount()).toBe('blocked');
    fetchMock.mockResolvedValueOnce(reply(409, { code: 'SOMETHING_ELSE' }));
    expect(await deleteMyAccount()).toBe('failed');
    fetchMock.mockResolvedValueOnce(new Response('not json', { status: 409 }));
    expect(await deleteMyAccount()).toBe('failed');
  });

  it('keeps its other outcomes: unavailable while the function is missing, failed for anything else', async () => {
    fetchMock.mockResolvedValueOnce(reply(404, { code: 'ACCOUNT_DELETE_OFF' }));
    expect(await deleteMyAccount()).toBe('unavailable');
    fetchMock.mockResolvedValueOnce(reply(503, {}));
    expect(await deleteMyAccount()).toBe('failed');
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(await deleteMyAccount()).toBe('failed');
  });

  it('asks nothing without a session', async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    expect(await deleteMyAccount()).toBe('failed');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('fetchAccountExitHold', () => {
  it('reads how many confirmed services are held and until when', async () => {
    fetchMock.mockResolvedValue(reply(200, { count: 2, until: '2026-11-20T15:00:00.000Z' }));
    expect(await fetchAccountExitHold()).toEqual({ count: 2, until: '2026-11-20T15:00:00.000Z' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/api\/account\/exit-hold$/);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });

  it('reads nothing held', async () => {
    fetchMock.mockResolvedValue(reply(200, { count: 0, until: null }));
    expect(await fetchAccountExitHold()).toEqual({ count: 0, until: null });
  });

  it('is null — "not known" — for a missing session, a failed or odd answer, or the network', async () => {
    mocks.getSession.mockResolvedValueOnce({ data: { session: null } });
    expect(await fetchAccountExitHold()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(reply(404, { code: 'ACCOUNT_EXIT_HOLD_OFF' }));
    expect(await fetchAccountExitHold()).toBeNull();
    fetchMock.mockResolvedValueOnce(reply(503, {}));
    expect(await fetchAccountExitHold()).toBeNull();
    fetchMock.mockResolvedValueOnce(reply(200, { count: 'many' }));
    expect(await fetchAccountExitHold()).toBeNull();
    fetchMock.mockResolvedValueOnce(reply(200, { count: -1, until: null }));
    expect(await fetchAccountExitHold()).toBeNull();
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(await fetchAccountExitHold()).toBeNull();
  });
});
