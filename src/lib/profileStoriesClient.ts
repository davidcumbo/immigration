/**
 * A member's live turismo story sequence for the profile header.
 * Browser → Worker (`GET /api/profile/stories`) → `profile_stories_page`.
 */

import { freshAccessToken } from './freshAccessToken';
import { platformUrl } from './platform';

/** First paint on the profile — only this many thumbs are fetched. */
export const PROFILE_STORIES_PAGE = 4;
/** Hard ceiling for the profile sequence (Worker max is 24). */
export const PROFILE_STORIES_LIMIT = 20;

export interface ProfileStory {
  id: string;
  user_id: string;
  media_url: string;
  media_type?: string | null;
  created_at?: string | null;
  expires_at?: string | null;
  description?: string | null;
  status?: string | null;
}

function asStories(value: unknown): ProfileStory[] {
  if (!value || typeof value !== 'object') return [];
  const rows = (value as { stories?: unknown }).stories;
  if (!Array.isArray(rows)) return [];
  return rows.filter((row): row is ProfileStory => (
    !!row
    && typeof row === 'object'
    && typeof (row as ProfileStory).id === 'string'
    && typeof (row as ProfileStory).user_id === 'string'
    && typeof (row as ProfileStory).media_url === 'string'
  ));
}

/** Soft-empty on any refusal — the profile must still open. */
export async function fetchProfileStories(
  userId: string,
  limit = PROFILE_STORIES_LIMIT,
  viewerId?: string,
): Promise<ProfileStory[]> {
  try {
    const token = await freshAccessToken(viewerId);
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(
      platformUrl(`/api/profile/stories?id=${encodeURIComponent(userId)}&limit=${limit}`),
      { headers },
    );
    if (!response.ok) return [];
    return asStories(await response.json());
  } catch {
    return [];
  }
}
