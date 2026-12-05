import { describe, expect, it, vi } from 'vitest';
import {
  runSuggestionNotify,
  suggestionNotifyDue,
  suggestionNotifyEnabled,
  SUGGESTION_NOTIFY_RPC,
} from './suggestionNotify';

describe('suggestionNotify', () => {
  it('is off unless SUGGESTION_NOTIFY is exactly on', () => {
    expect(suggestionNotifyEnabled({})).toBe(false);
    expect(suggestionNotifyEnabled({ SUGGESTION_NOTIFY: 'ON' })).toBe(true);
    expect(suggestionNotifyEnabled({ SUGGESTION_NOTIFY: 'true' })).toBe(false);
  });

  it('runs only in the first five minutes of each UTC hour', () => {
    expect(suggestionNotifyDue(Date.UTC(2026, 11, 5, 12, 0))).toBe(true);
    expect(suggestionNotifyDue(Date.UTC(2026, 11, 5, 12, 4))).toBe(true);
    expect(suggestionNotifyDue(Date.UTC(2026, 11, 5, 12, 5))).toBe(false);
  });

  it('calls the service-role tick RPC when due and enabled', async () => {
    const doFetch = vi.fn(async () => new Response(JSON.stringify({ scanned: 2, people: 1, communities: 1 }), { status: 200 }));
    const outcome = await runSuggestionNotify(
      {
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'service-key',
        SUGGESTION_NOTIFY: 'on',
      },
      Date.UTC(2026, 11, 5, 12, 0),
      doFetch as unknown as typeof fetch,
    );
    expect(outcome).toEqual({ enabled: true, status: 200 });
    expect(String(doFetch.mock.calls[0]?.[0])).toContain(`/rpc/${SUGGESTION_NOTIFY_RPC}`);
  });

  it('skips the slot without calling fetch', async () => {
    const doFetch = vi.fn();
    const outcome = await runSuggestionNotify(
      {
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'service-key',
        SUGGESTION_NOTIFY: 'on',
      },
      Date.UTC(2026, 11, 5, 12, 10),
      doFetch as unknown as typeof fetch,
    );
    expect(outcome.reason).toBe('skip_slot');
    expect(doFetch).not.toHaveBeenCalled();
  });
});
