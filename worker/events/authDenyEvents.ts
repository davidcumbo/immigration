/**
 * Auth-deny change events: profiles.is_banned / status flips → edge denylist KV.
 *
 *   trigger on public.profiles ─▶ pg_net ─▶ POST /api/internal/db-event (HMAC)
 *     ─▶ here: denyAuthUser / clearAuthDenyUser
 *
 * TRUST. Signature already verified by handleDbEvent. Payload is still untrusted: closed kind,
 * uuid user ids only, bounded list. Never writes anything except denylist keys.
 */

import { clearAuthDenyUser, denyAuthUser, type AuthDenyKv } from '../auth/denylist';

export const AUTH_DENY_EVENT_KIND = 'auth_deny';
export const AUTH_DENY_EVENT_MAX_MEMBERS = 100;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AuthDenyEvent {
  /** Accounts that must be refused at the edge until JWT expiry / TTL. */
  deny: string[];
  /** Accounts cleared from the denylist (unban). */
  clear: string[];
}

export function isAuthDenyEventBody(body: unknown): boolean {
  return !!body && typeof body === 'object' && !Array.isArray(body)
    && (body as Record<string, unknown>).kind === AUTH_DENY_EVENT_KIND;
}

export function parseAuthDenyEvent(body: unknown): AuthDenyEvent | null {
  if (!isAuthDenyEventBody(body)) return null;
  const raw = body as Record<string, unknown>;
  if (raw.v !== 1) return null;

  const collect = (field: string): string[] | null => {
    const value = raw[field];
    if (value === undefined || value === null) return [];
    if (!Array.isArray(value) || value.length > AUTH_DENY_EVENT_MAX_MEMBERS) return null;
    const out = new Set<string>();
    for (const id of value) {
      if (typeof id !== 'string' || !UUID_RE.test(id)) return null;
      out.add(id.toLowerCase());
    }
    return [...out];
  };

  const deny = collect('deny');
  const clear = collect('clear');
  if (!deny || !clear) return null;
  if (deny.length === 0 && clear.length === 0) return null;
  return { deny, clear };
}

export interface AuthDenyEventOutcome {
  denied: number;
  cleared: number;
  failed: number;
}

export async function applyAuthDenyEvent(
  env: { CACHE_KV?: AuthDenyKv },
  event: AuthDenyEvent,
): Promise<AuthDenyEventOutcome> {
  let denied = 0;
  let cleared = 0;
  let failed = 0;
  for (const id of event.deny) {
    if (await denyAuthUser(env, id, 'ban')) denied += 1;
    else failed += 1;
  }
  for (const id of event.clear) {
    try {
      await clearAuthDenyUser(env, id);
      cleared += 1;
    } catch {
      failed += 1;
    }
  }
  return { denied, cleared, failed };
}
