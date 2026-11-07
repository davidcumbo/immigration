import { freshAccessToken } from '../lib/freshAccessToken';
import { platformUrl } from '../lib/platform';
import { GUIDE_CHAPTER_NAMES, type GuideChapterName, type GuideProgress } from './core';

/**
 * The member's guide progress, through the Worker (worker/account/guide.ts), which runs the
 * database functions as the member. One read when the guide loads; one write per step passed.
 */

export const GUIDE_ROUTE = '/api/account/guide';

export type GuideOutcome =
  | { status: 'ok'; enabled: boolean; progress: GuideProgress }
  /** The migration is not applied yet (404 GUIDE_OFF): the guide shows nothing. */
  | { status: 'off' }
  | { status: 'failed' };

const isName = (value: string): value is GuideChapterName => (GUIDE_CHAPTER_NAMES as readonly string[]).includes(value);

/** The Worker's answer, field by field; an unknown chapter is dropped. */
export function parseGuideAnswer(payload: unknown): { enabled: boolean; progress: GuideProgress } | null {
  const guide = (payload as { guide?: unknown } | null)?.guide;
  if (!guide || typeof guide !== 'object' || Array.isArray(guide)) return null;
  const { enabled, chapters } = guide as { enabled?: unknown; chapters?: unknown };
  if (typeof enabled !== 'boolean' || !chapters || typeof chapters !== 'object' || Array.isArray(chapters)) return null;
  const progress: GuideProgress = {};
  for (const [name, row] of Object.entries(chapters as Record<string, unknown>)) {
    if (!isName(name) || !row || typeof row !== 'object') continue;
    const { step, done } = row as { step?: unknown; done?: unknown };
    if (typeof step !== 'number' || !Number.isInteger(step) || typeof done !== 'boolean') return null;
    progress[name] = { step, done };
  }
  return { enabled, progress };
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
