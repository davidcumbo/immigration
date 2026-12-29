/**
 * Trust maintenance tick: expire restrictions, clear aged strikes, auto level-up.
 *
 * Born "off" (TRUST_JOBS). Turn on only after 20261215200000_trust_jobs_tick.sql is applied.
 * Runs at most once per UTC hour on the Worker's five-minute cron (same slot as suggestion notify).
 */

export const TRUST_JOBS_RPC = 'trust_jobs_tick';
export const TRUST_JOBS_TIMEOUT_MS = 25_000;

export type TrustJobsEnv = {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  /** "off" (default) | "on". Anything else is off. */
  TRUST_JOBS?: string;
};

export type TrustJobsOutcome = {
  enabled: boolean;
  reason?: 'switch_off' | 'no_service_role_key' | 'skip_slot';
  status?: number;
};

export function trustJobsEnabled(env: TrustJobsEnv): boolean {
  return (env.TRUST_JOBS ?? 'off').trim().toLowerCase() === 'on';
}

/** Once per UTC hour on the five-minute cron (minute < 5). */
export function trustJobsDue(scheduledTime: number): boolean {
  return new Date(scheduledTime).getUTCMinutes() < 5;
}

export async function runTrustJobs(
  env: TrustJobsEnv,
  scheduledTime: number,
  doFetch: typeof fetch = fetch,
): Promise<TrustJobsOutcome> {
  if (!trustJobsEnabled(env)) return { enabled: false, reason: 'switch_off' };
  if (!trustJobsDue(scheduledTime)) return { enabled: false, reason: 'skip_slot' };
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    console.log(JSON.stringify({ msg: 'trust_jobs_skipped', reason: 'no_service_role_key' }));
    return { enabled: false, reason: 'no_service_role_key' };
  }

  try {
    const res = await doFetch(`${env.SUPABASE_URL}/rest/v1/rpc/${TRUST_JOBS_RPC}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        Authorization: `Bearer ${key}`,
        apikey: key,
      },
      body: JSON.stringify({ p_batch: 200 }),
      signal: AbortSignal.timeout(TRUST_JOBS_TIMEOUT_MS),
    });
    const text = await res.text().catch(() => '');
    if (!res.ok) {
      console.log(JSON.stringify({
        msg: 'trust_jobs_failed',
        status: res.status,
      }));
      return { enabled: true, status: res.status };
    }
    let counts: Record<string, unknown> = {};
    try {
      const parsed = text ? JSON.parse(text) : {};
      counts = (Array.isArray(parsed) ? parsed[0] : parsed) as Record<string, unknown>;
    } catch {
      counts = {};
    }
    console.log(JSON.stringify({
      msg: 'trust_jobs',
      expired_restrictions: counts.expired_restrictions ?? null,
      strikes_cleared: counts.strikes_cleared ?? null,
      promoted_l1: counts.promoted_l1 ?? null,
      promoted_l2: counts.promoted_l2 ?? null,
    }));
    return { enabled: true, status: res.status };
  } catch (error) {
    console.log(JSON.stringify({
      msg: 'trust_jobs_failed',
      error: (error as Error)?.name ?? 'unknown',
    }));
    return { enabled: true };
  }
}
