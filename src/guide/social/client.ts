import { freshAccessToken } from '../../lib/freshAccessToken';
import { platformUrl } from '../../lib/platform';
import { parseGuideState, type GuideChapterName, type GuideOutcome, type GuideProgress } from '../core';

/**
 * The social app's way to the guide's state: the Worker (worker/account/guide.ts), with the member's
 * bearer token, runs the database functions as the member. One read when the guide loads; one write
 * per step passed. HIMMIH Ads and Business reach the same functions through their own gateways.
 */

export const GUIDE_ROUTE = '/api/account/guide';

/** The Worker's answer: `{ ok, guide: { enabled, chapters } }`. */
export function parseGuideAnswer(payload: unknown): { enabled: boolean; progress: GuideProgress } | null {
  return parseGuideState((payload as { guide?: unknown } | null)?.guide);
}

async function call(userId: string, method: 'GET' | 'PUT', body?: { chapter: GuideChapterName; step: number; done: boolean }): Promise<GuideOutcome> {
  const token = await freshAccessToken(userId);
  if (!token) return { status: 'failed' };
  try {
    const response = await fetch(platformUrl(GUIDE_ROUTE), {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      cache: 'no-store',
      body: body ? JSON.stringify(body) : undefined,
    });
    if (response.status === 404) return { status: 'off' };
    if (!response.ok) return { status: 'failed' };
    const answer = parseGuideAnswer(await response.json().catch(() => null));
    return answer ? { status: 'ok', ...answer } : { status: 'failed' };
  } catch {
    return { status: 'failed' };
  }
}

export function fetchGuide(userId: string): Promise<GuideOutcome> {
  return call(userId, 'GET');
}

export function saveGuideStep(userId: string, chapter: GuideChapterName, step: number, done: boolean): Promise<GuideOutcome> {
  return call(userId, 'PUT', { chapter, step, done });
}
