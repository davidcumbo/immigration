/**
 * The database's recurring jobs, driven from Cloudflare's cron instead of the database's own
 * pg_cron.
 *
 * WHY. pg_cron runs a scheduler and a background worker inside Postgres, and writes five rows to
 * `cron.job_run_details` for every single run. Measured on production on 2026-10-09, over 36 days
 * of counters: that bookkeeping was 125 508 writes and 0.23 % of all database CPU, and an
 * every-minute pg_cron job is what took the whole site down on 2026-08-07. Moving the *trigger* out
 * of the database removes the scheduler, the background worker and the bookkeeping, and puts the
 * run where it can be seen in Workers Logs, retried and switched off without touching SQL.
 *
 * WHAT THIS DOES NOT DO — and the measurement says so plainly. These are plpgsql functions; the
 * work itself still executes inside Postgres. On the same counters the three functions it took
 * over from pg_cron cost
 * 732 285 ms, about 3.48 % of database CPU, and moving the trigger does not remove a millisecond
 * of that. Only rewriting the logic would, which would mean many more round trips and would very
 * likely be worse. What this change buys is the 0.23 %, the removal of a component with a known
 * history of taking the site down, and control. It is not a throughput win, and must not be sold
 * as one.
 *
 * DOUBLE-RUN IS THE REAL HAZARD. Two of those three have outward side effects: one sends the
 * pending notification emails, one advances advertising lifecycle state. If this ran while the
 * matching pg_cron job were still scheduled, every tick would fire twice and people would get
 * duplicate email. That is why `DB_JOBS` is born "off" and why the cutover is two steps, in this
 * order, each needing its own go:
 *
 *   1. ship this code with DB_JOBS "off"  → no behaviour change at all
 *   2. unschedule the three pg_cron jobs  → nothing runs them for at most one tick
 *   3. set DB_JOBS "on" (a vars deploy)   → the Worker runs them every five minutes
 *
 * Rolling back is the same list backwards: DB_JOBS "off", then re-schedule in pg_cron.
 *
 * The calls run SEQUENTIALLY, not in parallel. pg_cron deliberately staggered them across minutes
 * 0/5, 2/5 and 4/5 to keep only one of them on the database at a time, and running them one after
 * another preserves that without needing three cron expressions.
 *
 * A FOURTH JOB WAS BORN HERE (services & scheduling v2): booking_housekeeping expires the requests
 * nobody answered, completes the sessions that are over and cancels the bookings of a business
 * left without an owner. It replaced no pg_cron job (`was: 'none'`), so it has no fallback: with
 * DB_JOBS "off" nothing does that work. It runs FIRST, so an expiry it writes is emailed by
 * dispatch_pending_notification_emails in the same tick and create_booking_reminders never
 * reminds anyone of a booking that tick expired.
 *
 * A FIFTH, panfilo_housekeeping (Modo PANFILO.ai), runs right after it: it expires the requests
 * for quotes nobody answered and the quotes past their validity, writes the 12-hour reminders,
 * closes what a banned member or an unlisted page left open, and redacts or deletes old requests
 * (retention). Also `was: 'none'`: nothing else does that work.
 *
 * A SIXTH, talent_close_expired_jobs (2026-12-09): closes HIMMIH Talent OPEN jobs whose closes_at
 * has passed so /jobs and Business stay aligned (public list already hid them; Business still
 * showed OPEN). `was: 'none'`.
 */

/** The cron expression this runs on — the Worker's existing five-minute tick. */
export const DB_JOBS_CRON = '*/5 * * * *';

/** Generous: the slowest of these measured 49.9 ms on average, but a cold start can be far worse. */
export const DB_JOB_TIMEOUT_MS = 20_000;

export interface DbJobsEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  /** "off" (default) | "on". Anything else is "off": a typo must never start running jobs. */
  DB_JOBS?: string;
}

/**
 * The jobs, in the order they run: booking_housekeeping first (see the header), then the three in
 * the order pg_cron fired them. `fn` is a parameterless SECURITY DEFINER function owned by
 * postgres; `was` records the pg_cron schedule it replaces so the two can be compared, and 'none'
 * means it replaced no pg_cron job.
 */
export const DB_JOBS = Object.freeze([
  Object.freeze({ name: 'booking_housekeeping', fn: 'booking_housekeeping', was: 'none' }),
  Object.freeze({ name: 'panfilo_housekeeping', fn: 'panfilo_housekeeping', was: 'none' }),
  Object.freeze({ name: 'talent_close_expired_jobs', fn: 'talent_close_expired_jobs', was: 'none' }),
  Object.freeze({ name: 'create_booking_reminders', fn: 'create_booking_reminders', was: '*/5 * * * *' }),
  Object.freeze({ name: 'dispatch_pending_notification_emails', fn: 'dispatch_pending_notification_emails', was: '2-59/5 * * * *' }),
  Object.freeze({ name: 'ads_lifecycle_tick', fn: 'ads_lifecycle_tick', was: '4-59/5 * * * *' }),
] as const);

export type DbJobName = typeof DB_JOBS[number]['name'];

export interface DbJobOutcome {
  enabled: boolean;
  reason?: 'switch_off' | 'no_service_role_key';
  ran: string[];
  failed: string[];
}

/** True only for the exact string "on". A blank, mistyped or absent value never runs anything. */
export function dbJobsEnabled(env: DbJobsEnv): boolean {
  return (env.DB_JOBS ?? 'off').trim().toLowerCase() === 'on';
}

/**
 * One parameterless RPC as the service role. Separate from worker/supabaseRpc.ts on purpose: that
 * module is the user-token path and documents that it never carries a service-role key.
 */
async function callServiceRpc(
  env: DbJobsEnv,
  key: string,
  fn: string,
  doFetch: typeof fetch,
): Promise<{ ok: boolean; status: number }> {
  const res = await doFetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
      Authorization: `Bearer ${key}`,
      apikey: key,
    },
    body: '{}',
    signal: AbortSignal.timeout(DB_JOB_TIMEOUT_MS),
  });
  // The return value is a count we do not need; draining keeps the connection reusable.
  await res.body?.cancel().catch(() => {});
  return { ok: res.ok, status: res.status };
}

/**
 * Runs every job once, in order. A failure is isolated: it is logged and the next job still runs,
 * and the tick never throws out of the scheduled handler — the next tick retries, which is exactly
 * what pg_cron did. Logs are payload-free: the job name, whether it succeeded, and the status.
 */
export async function runDatabaseJobs(env: DbJobsEnv, doFetch: typeof fetch = fetch): Promise<DbJobOutcome> {
  const ran: string[] = [];
  const failed: string[] = [];
  if (!dbJobsEnabled(env)) return { enabled: false, reason: 'switch_off', ran, failed };
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    console.log(JSON.stringify({ msg: 'db_jobs_skipped', reason: 'no_service_role_key' }));
    return { enabled: false, reason: 'no_service_role_key', ran, failed };
  }
  for (const job of DB_JOBS) {
    try {
      const answer = await callServiceRpc(env, key, job.fn, doFetch);
      if (answer.ok) {
        ran.push(job.name);
      } else {
        failed.push(job.name);
        console.log(JSON.stringify({ msg: 'db_job_failed', job: job.name, status: answer.status }));
      }
    } catch (error) {
      failed.push(job.name);
      console.log(JSON.stringify({
        msg: 'db_job_failed',
        job: job.name,
        error: (error as Error)?.name ?? 'unknown',
      }));
    }
  }
  return { enabled: true, ran, failed };
}
