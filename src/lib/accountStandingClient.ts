import { freshAccessToken } from './freshAccessToken';
import { platformUrl } from './platform';

/**
 * What the platform holds against the member's account, through the Worker
 * (worker/account/standing.ts), which reads it as the member. Settings › Estado da conta draws it.
 */

export const ACCOUNT_STANDING_ROUTE = '/api/account/standing';

export interface AccountStanding {
  removedPosts: number;
  /** At least this many: the Worker stopped counting. */
  removedPostsCapped: boolean;
}

export type AccountStandingOutcome = { status: 'ok'; standing: AccountStanding } | { status: 'failed' };

export function parseStandingAnswer(payload: unknown): AccountStanding | null {
  const standing = (payload as { standing?: unknown } | null)?.standing;
  if (!standing || typeof standing !== 'object') return null;
  const { removed_posts, removed_posts_capped } = standing as { removed_posts?: unknown; removed_posts_capped?: unknown };
  if (typeof removed_posts !== 'number' || !Number.isInteger(removed_posts) || removed_posts < 0) return null;
  return { removedPosts: removed_posts, removedPostsCapped: removed_posts_capped === true };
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
