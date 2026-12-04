/**
 * Light cover queue of live turismo stories by a group's current members.
 * Browser → Worker (`GET /api/groups/stories`) → `group_stories_page`.
 * Thumbnails only; opening a story uses the shared `openStory` host.
 */
import { platformUrl } from './platform';
import { supabase } from './supabase';

/** Hard cap for the cover fila — keep the group page cheap. */
export const GROUP_STORIES_LIMIT = 8;

export interface GroupCoverStory {
  id: string;
  user_id: string;
  media_url: string;
  media_type?: string | null;
  created_at?: string | null;
  expires_at?: string | null;
  full_name?: string | null;
  avatar_url?: string | null;
}

function asStories(value: unknown): GroupCoverStory[] {
  if (!value || typeof value !== 'object') return [];
  const rows = (value as { stories?: unknown }).stories;
  if (!Array.isArray(rows)) return [];
  return rows.filter((row): row is GroupCoverStory => (
    !!row
    && typeof row === 'object'
    && typeof (row as GroupCoverStory).id === 'string'
    && typeof (row as GroupCoverStory).user_id === 'string'
    && typeof (row as GroupCoverStory).media_url === 'string'
  ));
}

/** Cover fila rows. Empty on any refusal. Does not block the group open path. */
export async function fetchGroupStories(groupId: string, limit = GROUP_STORIES_LIMIT): Promise<GroupCoverStory[]> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const response = await fetch(
      platformUrl(`/api/groups/stories?id=${encodeURIComponent(groupId)}&limit=${limit}`),
      { headers },
    );
    if (!response.ok) return [];
    return asStories(await response.json());
  } catch {
    return [];
  }
}
