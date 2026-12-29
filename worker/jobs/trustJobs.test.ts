import { describe, expect, it, vi } from 'vitest';
import {
  runTrustJobs,
  trustJobsDue,
  trustJobsEnabled,
  TRUST_JOBS_RPC,
} from './trustJobs';

describe('trustJobs', () => {
  it('is off unless TRUST_JOBS is exactly on', () => {
    expect(trustJobsEnabled({})).toBe(false);
    expect(trustJobsEnabled({ TRUST_JOBS: 'ON' })).toBe(true);
    expect(trustJobsEnabled({ TRUST_JOBS: 'true' })).toBe(false);
  });

  it('runs only in the first five minutes of each UTC hour', () => {
    expect(trustJobsDue(Date.UTC(2026, 11, 15, 12, 0))).toBe(true);
    expect(trustJobsDue(Date.UTC(2026, 11, 15, 12, 4))).toBe(true);
    expect(trustJobsDue(Date.UTC(2026, 11, 15, 12, 5))).toBe(false);
  });

  it('calls the service-role tick RPC when due and enabled', async () => {
    const doFetch = vi.fn(async () =>
      new Response(JSON.stringify({
        expired_restrictions: 1,
        strikes_cleared: 2,
        promoted_l1: 3,
        promoted_l2: 0,
      }), { status: 200 }),
    );
    const outcome = await runTrustJobs(
      {
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'service-key',
        TRUST_JOBS: 'on',
      },
      Date.UTC(2026, 11, 15, 12, 0),
      doFetch as unknown as typeof fetch,
    );
    expect(outcome).toEqual({ enabled: true, status: 200 });
    expect(String(doFetch.mock.calls[0]?.[0])).toContain(`/rpc/${TRUST_JOBS_RPC}`);
  });

  it('skips the slot without calling fetch', async () => {
    const doFetch = vi.fn();
    const outcome = await runTrustJobs(
      {
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'service-key',
        TRUST_JOBS: 'on',
      },
      Date.UTC(2026, 11, 15, 12, 10),
      doFetch as unknown as typeof fetch,
    );
    expect(outcome.reason).toBe('skip_slot');
    expect(doFetch).not.toHaveBeenCalled();
  });
});
