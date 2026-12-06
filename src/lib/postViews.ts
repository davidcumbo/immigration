/**
 * Record that posts were shown in the feed — Worker POST /api/posts/views.
 * Never a direct supabase.rpc (owner rule: no new browser database calls).
 */
import { platformUrl } from './platform';
import { supabase } from './supabase';

const pending = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

async function flushPostViews(): Promise<void> {
  const ids = [...pending];
  pending.clear();
  flushTimer = null;
  if (ids.length === 0) return;
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return;
  try {
    await fetch(platformUrl('/api/posts/views'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ids }),
      keepalive: true,
    });
  } catch {
    // Views are best-effort; a failed batch must not break the feed.
  }
}

/** Queue a post id for Creator / Hub view metrics (deduped per page load). */
export function reportPostView(postId: string): void {
  if (!postId || pending.has(postId)) return;
  pending.add(postId);
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    void flushPostViews();
  }, 400);
}

export function reportPostViews(ids: readonly string[]): void {
  for (const id of ids) reportPostView(id);
}
