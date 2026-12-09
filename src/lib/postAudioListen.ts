/**
 * Record that the viewer started playback on a voice post —
 * Worker POST /api/posts/audio-listen. Never a direct supabase.rpc.
 */
import { platformUrl } from './platform';
import { supabase } from './supabase';

const reported = new Set<string>();

/** Fire once per post per page load when the listener presses play. */
export async function reportAudioListen(postId: string): Promise<number | null> {
  if (!postId || reported.has(postId)) return null;
  reported.add(postId);
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return null;
  try {
    const response = await fetch(platformUrl('/api/posts/audio-listen'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ postId }),
      keepalive: true,
    });
    if (!response.ok) return null;
    const body = (await response.json().catch(() => null)) as { listens?: unknown } | null;
    return typeof body?.listens === 'number' ? body.listens : null;
  } catch {
    return null;
  }
}
