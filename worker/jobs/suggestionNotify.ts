/**
 * Low-frequency suggestion notices: people + communities via suggestion_notify_tick.
 *
 * Born "off" (SUGGESTION_NOTIFY). Turn on only after
 * 20261205080000_suggestion_notifications.sql is applied. Runs at most once per
 * UTC hour on the Worker's five-minute cron (same slot pattern as transfer-evidence purge).
 */

export const SUGGESTION_NOTIFY_RPC = 'suggestion_notify_tick';
export const SUGGESTION_NOTIFY_TIMEOUT_MS = 25_000;

export type SuggestionNotifyEnv = {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  /** "off" (default) | "on". Anything else is off. */
  SUGGESTION_NOTIFY?: string;
};

export type SuggestionNotifyOutcome = {
  enabled: boolean;
  reason?: 'switch_off' | 'no_service_role_key' | 'skip_slot';
  status?: number;
};

export function suggestionNotifyEnabled(env: SuggestionNotifyEnv): boolean {
  return (env.SUGGESTION_NOTIFY ?? 'off').trim().toLowerCase() === 'on';
}

/** Once per UTC hour on the five-minute cron (minute < 5). */
export function suggestionNotifyDue(scheduledTime: number): boolean {
  return new Date(scheduledTime).getUTCMinutes() < 5;
}

export async function runSuggestionNotify(
  env: SuggestionNotifyEnv,
  scheduledTime: number,
  doFetch: typeof fetch = fetch,
): Promise<SuggestionNotifyOutcome> {
  if (!suggestionNotifyEnabled(env)) return { enabled: false, reason: 'switch_off' };
  if (!suggestionNotifyDue(scheduledTime)) return { enabled: false, reason: 'skip_slot' };
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    console.log(JSON.stringify({ msg: 'suggestion_notify_skipped', reason: 'no_service_role_key' }));
    return { enabled: false, reason: 'no_service_role_key' };
  }

  try {
    const res = await doFetch(`${env.SUPABASE_URL}/rest/v1/rpc/${SUGGESTION_NOTIFY_RPC}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        Authorization: `Bearer ${key}`,
        apikey: key,
      },
      body: JSON.stringify({ p_batch: 25 }),
      signal: AbortSignal.timeout(SUGGESTION_NOTIFY_TIMEOUT_MS),
    });
    const text = await res.text().catch(() => '');
    if (!res.ok) {
      console.log(JSON.stringify({
        msg: 'suggestion_notify_failed',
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
      msg: 'suggestion_notify',
      scanned: counts.scanned ?? null,
      people: counts.people ?? null,
      communities: counts.communities ?? null,
    }));
    return { enabled: true, status: res.status };
  } catch (error) {
    console.log(JSON.stringify({
      msg: 'suggestion_notify_failed',
      error: (error as Error)?.name ?? 'unknown',
    }));
    return { enabled: true };
  }
}
