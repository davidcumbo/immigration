/**
 * Client for the cached story-comments Worker route (`GET /api/social/story-comments`, see
 * worker/cache/storyComments.ts). Unlike post/short/journey comments — which CommentSection
 * still reads directly from Supabase — a story's thread goes through this cached route on
 * purpose: it is the one comment surface a viewer opens and closes repeatedly while paging
 * through a tray of stories, so the same thread gets re-requested far more often per minute
 * than a post's comments ever are.
 *
 * Deliberately excludes any per-viewer field (no "did I like this" flag) — see the Worker
 * module's own header for why. CommentSection fetches that separately, uncached, exactly as
 * it already does for post/short comments.
 */
import { platformUrl } from './platform';


export interface StoryCommentRow {
  id: string;
  parent_id: string | null;
  author_id: string;
  content: string;
  /** Voice note under /media/audios/… when present. */
  media_url?: string | null;
  created_at: string;
  likes_count: number;
  full_name: string | null;
  avatar_url: string | null;
}

export async function fetchStoryComments(storyId: string, accessToken: string): Promise<StoryCommentRow[] | null> {
  try {
    const response = await fetch(platformUrl(`/api/social/story-comments?storyId=${encodeURIComponent(storyId)}`), {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as { comments?: unknown };
    return Array.isArray(payload.comments) ? (payload.comments as StoryCommentRow[]) : null;
  } catch {
    return null;
  }
}
