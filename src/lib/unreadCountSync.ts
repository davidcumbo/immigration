/**
 * Sync absolute unread totals to the edge counter queue (POST /api/session/unread-count).
 * Called after mark-read / inbox load so the Feed badge number matches the list — never a
 * COUNT on the pulse path.
 */

import { platformUrl } from './platform';

export const SESSION_UNREAD_COUNT_ROUTE = '/api/session/unread-count';

export interface UnreadCountSyncBody {
  messages?: number;
  notifications?: number;
}

export async function syncUnreadCounts(
  token: string,
  body: UnreadCountSyncBody,
  transport: { fetch: typeof fetch } = { fetch },
): Promise<boolean> {
  const keys = Object.keys(body);
  if (keys.length === 0) return false;
  for (const key of keys) {
    const value = body[key as keyof UnreadCountSyncBody];
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) return false;
  }
  try {
    const response = await transport.fetch(platformUrl(SESSION_UNREAD_COUNT_ROUTE), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
