import { freshAccessToken } from './freshAccessToken';
import { platformUrl } from './platform';

/**
 * What the platform holds against the member's account, through the Worker
 * (worker/account/standing.ts), which reads it as the member. Settings › Estado da conta draws it.
 */

export const ACCOUNT_STANDING_ROUTE = '/api/account/standing';

export interface TrustStandingView {
  level: number;
  points: number;
  strikes: number;
  lastViolationAt: string | null;
  restrictedDm: boolean;
  restrictions: Array<{ feature: string; until: string; reason: string }>;
}

export interface AccountStanding {
  removedPosts: number;
  /** At least this many: the Worker stopped counting. */
  removedPostsCapped: boolean;
  trust: TrustStandingView | null;
  appealUsed: boolean;
}

export type AccountStandingOutcome = { status: 'ok'; standing: AccountStanding } | { status: 'failed' };

function parseTrust(raw: unknown): TrustStandingView | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.level !== 'number' || typeof row.points !== 'number' || typeof row.strikes !== 'number') return null;
  const restrictionsRaw = Array.isArray(row.restrictions) ? row.restrictions : [];
  const restrictions: TrustStandingView['restrictions'] = [];
  for (const item of restrictionsRaw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.feature !== 'string' || typeof r.until !== 'string' || typeof r.reason !== 'string') continue;
    restrictions.push({ feature: r.feature, until: r.until, reason: r.reason });
  }
  return {
    level: row.level,
    points: row.points,
    strikes: row.strikes,
    lastViolationAt: typeof row.last_violation_at === 'string' ? row.last_violation_at : null,
    restrictedDm: row.restricted_dm === true,
    restrictions,
  };
}

export function parseStandingAnswer(payload: unknown): AccountStanding | null {
  const standing = (payload as { standing?: unknown } | null)?.standing;
  if (!standing || typeof standing !== 'object') return null;
  const { removed_posts, removed_posts_capped, trust, appeal_used } = standing as {
    removed_posts?: unknown;
    removed_posts_capped?: unknown;
    trust?: unknown;
    appeal_used?: unknown;
  };
  if (typeof removed_posts !== 'number' || !Number.isInteger(removed_posts) || removed_posts < 0) return null;
  return {
    removedPosts: removed_posts,
    removedPostsCapped: removed_posts_capped === true,
    trust: parseTrust(trust),
    appealUsed: appeal_used === true,
  };
}

export async function submitAccountAppeal(reason: string): Promise<'ok' | 'used' | 'failed'> {
  const token = await freshAccessToken();
  if (!token) return 'failed';
  try {
    const response = await fetch(platformUrl('/api/account/appeal'), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    if (response.status === 409) return 'used';
    return response.ok ? 'ok' : 'failed';
  } catch {
    return 'failed';
  }
}

export async function fetchAccountStanding(): Promise<AccountStandingOutcome> {
  const token = await freshAccessToken();
  if (!token) return { status: 'failed' };
  try {
    const response = await fetch(platformUrl(ACCOUNT_STANDING_ROUTE), {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
    if (!response.ok) return { status: 'failed' };
    const standing = parseStandingAnswer(await response.json().catch(() => null));
    return standing ? { status: 'ok', standing } : { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}
