/**
 * The database jobs driven from Cloudflare's cron (worker/jobs/dbJobs.ts).
 *
 * The switch defaulting to off is the whole safety story: two of the three jobs taken over from
 * pg_cron have outward side effects, so a tick that fires while pg_cron still has them scheduled
 * would send duplicate email. The fourth, booking_housekeeping, replaced nothing and runs first.
 * These tests pin that the switch is off unless it says exactly "on", that nothing runs without a
 * credential, that the calls are sequential, that one failure never stops the others or escapes the
 * handler, and that no log line carries the service-role key.
 */
import { describe, expect, it, vi } from 'vitest';
import { DB_JOBS, dbJobsEnabled, runDatabaseJobs, type DbJobsEnv } from './dbJobs';

const KEY = 'service-role-key-value';
const makeEnv = (overrides: Partial<DbJobsEnv> = {}): DbJobsEnv => ({
  SUPABASE_URL: 'https://db.example.com',
  SUPABASE_SERVICE_ROLE_KEY: KEY,
  DB_JOBS: 'on',
  ...overrides,
});

/** A fetch that records each call and answers 200 unless told otherwise. */
function recorder(answer: (fn: string) => { status: number } | Error = () => ({ status: 200 })) {
  const calls: string[] = [];
  const doFetch = vi.fn(async (url: string | URL | Request) => {
    const fn = String(url).split('/rpc/')[1] ?? String(url);
    calls.push(fn);
    const result = answer(fn);
    if (result instanceof Error) throw result;
    return new Response(null, { status: result.status });
  });
  return { calls, doFetch: doFetch as unknown as typeof fetch };
}

describe('the switch', () => {
  it('is off when absent, and calls nothing', async () => {
    const { calls, doFetch } = recorder();
    const outcome = await runDatabaseJobs({ SUPABASE_URL: 'https://db.example.com', SUPABASE_SERVICE_ROLE_KEY: KEY }, doFetch);
    expect(outcome).toMatchObject({ enabled: false, reason: 'switch_off', ran: [], failed: [] });
    expect(calls).toEqual([]);
  });

  it('is on only for exactly "on", case and padding aside', () => {
    for (const value of ['on', 'ON', ' on ', 'On']) expect(dbJobsEnabled(makeEnv({ DB_JOBS: value }))).toBe(true);
    for (const value of ['off', 'yes', 'true', '1', '', 'onn', undefined]) {
      expect(dbJobsEnabled(makeEnv({ DB_JOBS: value }))).toBe(false);
    }
  });

  it('runs nothing without a service-role key, even when on', async () => {
    const { calls, doFetch } = recorder();
    const outcome = await runDatabaseJobs(makeEnv({ SUPABASE_SERVICE_ROLE_KEY: undefined }), doFetch);
    expect(outcome).toMatchObject({ enabled: false, reason: 'no_service_role_key' });
    expect(calls).toEqual([]);
  });
});

describe('the run', () => {
  it('calls every job one at a time: housekeepings first (incl. talent expiry), then the order pg_cron fired them', async () => {
    const { calls, doFetch } = recorder();
    const outcome = await runDatabaseJobs(makeEnv(), doFetch);
    // Housekeeping before the reminders and the emails: an expiry is emailed in the same tick, and
    // no reminder is written for a booking that tick expired. Talent expiry is also was:'none'.
    expect(calls).toEqual([
      'booking_housekeeping',
      'panfilo_housekeeping',
      'talent_close_expired_jobs',
      'create_booking_reminders',
      'dispatch_pending_notification_emails',
      'ads_lifecycle_tick',
    ]);
    expect(calls).toEqual(DB_JOBS.map((job) => job.fn));
    expect(outcome).toMatchObject({ enabled: true, failed: [] });
    expect(outcome.ran).toEqual(DB_JOBS.map((job) => job.name));
  });

  it('sends the service role in both headers and asks for no body back', async () => {
    const seen: RequestInit[] = [];
    const doFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      seen.push(init ?? {});
      return new Response(null, { status: 200 });
    }) as unknown as typeof fetch;
    await runDatabaseJobs(makeEnv(), doFetch);
    expect(seen).toHaveLength(DB_JOBS.length);
    for (const init of seen) {
      const headers = init.headers as Record<string, string>;
      expect(init.method).toBe('POST');
      expect(headers.Authorization).toBe(`Bearer ${KEY}`);
      expect(headers.apikey).toBe(KEY);
      expect(headers.Prefer).toBe('return=minimal');
      expect(init.body).toBe('{}');
    }
  });

  it('isolates a failing job: the rest still run and it is reported', async () => {
    const { calls, doFetch } = recorder((fn) => (fn === 'dispatch_pending_notification_emails' ? { status: 500 } : { status: 200 }));
    const outcome = await runDatabaseJobs(makeEnv(), doFetch);
    expect(calls).toHaveLength(DB_JOBS.length);
    expect(outcome.failed).toEqual(['dispatch_pending_notification_emails']);
    expect(outcome.ran).toEqual([
      'booking_housekeeping',
      'panfilo_housekeeping',
      'talent_close_expired_jobs',
      'create_booking_reminders',
      'ads_lifecycle_tick',
    ]);
  });

  it('never lets a thrown error escape, and still runs what follows', async () => {
    const { calls, doFetch } = recorder((fn) => (fn === 'booking_housekeeping' ? new Error('TimeoutError') : { status: 200 }));
    const outcome = await runDatabaseJobs(makeEnv(), doFetch);
    expect(calls).toHaveLength(DB_JOBS.length);
    expect(outcome.failed).toEqual(['booking_housekeeping']);
    expect(outcome.ran).toEqual([
      'panfilo_housekeeping',
      'talent_close_expired_jobs',
      'create_booking_reminders',
      'dispatch_pending_notification_emails',
      'ads_lifecycle_tick',
    ]);
  });

  it('logs the failure without the credential or a payload', async () => {
    const lines: string[] = [];
    const spy = vi.spyOn(console, 'log').mockImplementation((line: unknown) => { lines.push(String(line)); });
    try {
      const { doFetch } = recorder(() => ({ status: 503 }));
      await runDatabaseJobs(makeEnv(), doFetch);
    } finally {
      spy.mockRestore();
    }
    expect(lines).toHaveLength(DB_JOBS.length);
    for (const line of lines) {
      expect(line).not.toContain(KEY);
      const parsed = JSON.parse(line);
      expect(parsed).toMatchObject({ msg: 'db_job_failed', status: 503 });
      expect(Object.keys(parsed).sort()).toEqual(['job', 'msg', 'status']);
    }
  });
});

describe('what it replaces', () => {
  it('records the pg_cron schedule each job took over, so the cutover can be checked', () => {
    // 'none': booking / panfilo / talent_close_expired replaced no pg_cron job, so nothing else runs them.
    expect(DB_JOBS.map((job) => job.was)).toEqual(['none', 'none', 'none', '*/5 * * * *', '2-59/5 * * * *', '4-59/5 * * * *']);
    expect(DB_JOBS.map((job) => job.fn)).toContain('talent_close_expired_jobs');
  });
});
