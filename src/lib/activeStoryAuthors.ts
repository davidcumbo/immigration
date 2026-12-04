/**
 * Members with a live story — one Worker read for every Avatar ring on the platform.
 *
 * `GET /api/stories/active-authors` collapses the stories pool to author → story ids.
 * Soft-empty on miss so a ring failure never breaks a face.
 */

import { freshAccessToken } from './freshAccessToken';
import { platformUrl } from './platform';

export type ActiveStoryAuthor = { id: string; storyIds: string[] };

export async function fetchActiveStoryAuthors(): Promise<ActiveStoryAuthor[]> {
  try {
    const token = await freshAccessToken();
    if (!token) return [];
    const response = await fetch(platformUrl('/api/stories/active-authors'), {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    });
    if (!response.ok) return [];
    const payload = (await response.json()) as { authors?: unknown };
    if (!Array.isArray(payload.authors)) return [];
    const out: ActiveStoryAuthor[] = [];
    for (const row of payload.authors) {
      if (!row || typeof row !== 'object') continue;
      const r = row as Record<string, unknown>;
      if (typeof r.id !== 'string' || !Array.isArray(r.storyIds)) continue;
      const storyIds = r.storyIds.filter((id): id is string => typeof id === 'string' && id.length > 0);
      if (storyIds.length) out.push({ id: r.id, storyIds });
    }
    return out;
  } catch {
    return [];
  }
}
