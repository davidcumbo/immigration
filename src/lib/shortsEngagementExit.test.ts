// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Shorts telemetry sent as the page goes away (lib/shortsClient.ts). A Short's events
 * now leave once, as the viewer moves on; the batch of the Short being watched when the app
 * is closed must survive the close — an ordinary request is cancelled with the page.
 */
const mocks = vi.hoisted(() => ({ rpc: vi.fn(async () => ({ error: null })) }));
vi.mock('./supabase', () => ({ AUTH_STORAGE_KEY: 'edx-immigration-auth-token', supabase: { rpc: mocks.rpc } }));
vi.mock('./socialApi', () => ({ socialApi: {} }));

import { recordShortEngagementOnExit, resetWorkerCapabilitiesForTests } from './shortsClient';
import { resetEngagementPipeline, sendToPipeline } from './engagementPipeline';

const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://project.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-key');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockClear();
  mocks.rpc.mockClear();
  window.localStorage.clear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('recordShortEngagementOnExit', () => {
  it('leaves with keepalive, authorised with the stored session, to the same RPC', () => {
    window.localStorage.setItem('edx-immigration-auth-token', JSON.stringify({ access_token: 'jwt-1' }));
    recordShortEngagementOnExit('short-1', [{ type: 'impression' }], 'for_you');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://project.supabase.co/rest/v1/rpc/shorts_record_engagement');
    expect(init.keepalive).toBe(true);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer jwt-1');
    expect(JSON.parse(String(init.body))).toEqual({ p_short_id: 'short-1', p_events: [{ type: 'impression' }], p_surface: 'for_you' });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('without a stored session, falls back to the ordinary call rather than dropping the batch', () => {
    recordShortEngagementOnExit('short-1', [{ type: 'impression' }], 'for_you');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.rpc).toHaveBeenCalledWith('shorts_record_engagement', expect.objectContaining({ p_short_id: 'short-1' }));
  });

  it('sends nothing for an empty batch', () => {
    window.localStorage.setItem('edx-immigration-auth-token', JSON.stringify({ access_token: 'jwt-1' }));
    recordShortEngagementOnExit('short-1', [], 'for_you');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('uses the engagement queue on exit only once it has accepted a batch in this tab', async () => {
    window.localStorage.setItem('edx-immigration-auth-token', JSON.stringify({ access_token: 'jwt-1' }));
    // The queue answered 202 earlier in this tab (lib/engagementPipeline.ts learns from it).
    await sendToPipeline(
      { shortId: 'short-0', surface: 'for_you', events: [{ type: 'impression' }] },
      'jwt-1',
      'id-0',
      { fetch: (async () => new Response(null, { status: 202 })) as unknown as typeof fetch, now: Date.now },
    );
    recordShortEngagementOnExit('short-1', [{ type: 'impression' }], 'for_you');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/events/shorts');
    expect(init.keepalive).toBe(true);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer jwt-1');
    expect(JSON.parse(String(init.body)).items).toEqual([{ shortId: 'short-1', surface: 'for_you', events: [{ type: 'impression' }] }]);
    expect(mocks.rpc).not.toHaveBeenCalled();
    resetEngagementPipeline();
  });

  it('on exit too, the Worker in production is never sent a playback_error, nor a batch of nothing else', async () => {
    window.localStorage.setItem('edx-immigration-auth-token', JSON.stringify({ access_token: 'jwt-1' }));
    resetWorkerCapabilitiesForTests();
    await sendToPipeline(
      { shortId: 'short-0', surface: 'for_you', events: [{ type: 'impression' }] },
      'jwt-1',
      'id-0',
      { fetch: (async () => new Response(null, { status: 202 })) as unknown as typeof fetch, now: Date.now },
    );
    recordShortEngagementOnExit('short-1', [{ type: 'playback_error', reason: 'stalled' }], 'for_you');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
    recordShortEngagementOnExit('short-1', [{ type: 'view', watch_ms: 3000 }, { type: 'playback_error', reason: 'stalled' }], 'for_you');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body)).items[0].events).toEqual([{ type: 'view', watch_ms: 3000 }]);
    resetEngagementPipeline();
  });
});
