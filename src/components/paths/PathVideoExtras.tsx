/**
 * Everything Paths adds to a video page, in one boundary.
 *
 * Kept as a single component so PostPage's own tree stays a one-line change and so there
 * is exactly one place where "Paths failed" is handled. It renders below the existing
 * PostCard and never wraps, replaces or reaches into it — the YouTube embed, the card and
 * every existing interaction are untouched (§3, §24).
 *
 * ORDER ON SCREEN, deliberately: the Path indicator sits directly under the video (it is
 * context for what you are watching), the related rail comes next (it is the continuation
 * of the loop), and the contextual actions come last — so nothing about acting on a Path
 * ever sits between a viewer and the next video.
 */

import { useEffect, useRef } from 'react';
import { useMyPaths, useRelatedVideos } from '../../hooks/usePaths';
import { flushPathSignals, startVideoWatch } from '../../lib/paths/signals';
import { PathIndicator } from './PathIndicator';
import { RelatedVideos } from './RelatedVideos';
import { PathActions } from './PathActions';

interface PathVideoExtrasProps {
  postId: string;
}

export function PathVideoExtras({ postId }: PathVideoExtrasProps) {
  const { result, isLoading } = useRelatedVideos(postId);
  const { paths } = useMyPaths();

  /**
   * One viewing session per post visit.
   *
   * Measured at the page level rather than inside the player, because the platform embeds
   * YouTube as a plain <iframe> with no IFrame API — there is no way to observe playback
   * itself. What IS real is how long this page stayed open, so that is what gets recorded:
   * a `video_open` on arrival, then either a quick-abandon or a dwell-time `video_watch`
   * on leaving. No completion event and no percentage is ever emitted here, because
   * neither is measurable and inventing them would corrupt the scoring (§19).
   */
  const sessionRef = useRef<{ close: () => void } | null>(null);
  useEffect(() => {
    sessionRef.current = startVideoWatch(postId, 'video_page');
    return () => {
      sessionRef.current?.close();
      sessionRef.current = null;
      flushPathSignals();
    };
  }, [postId]);

  // The single most relevant Path for this viewer. Only ever populated when the server
  // judged confidence HIGH — `paths_my_state` will not return a merely-plausible guess.
  const activePath = paths[0];

  return (
    <>
      {activePath && <PathIndicator path={activePath} surface="video_page" />}

      <RelatedVideos
        videos={result.videos}
        isLoading={isLoading}
        personalized={result.personalized}
      />

      {activePath && (
        <PathActions
          pathId={activePath.id}
          type={activePath.type}
          context={{
            country: activePath.destination_country,
            city: activePath.destination_city,
            industry: activePath.industry,
          }}
        />
      )}
    </>
  );
}
