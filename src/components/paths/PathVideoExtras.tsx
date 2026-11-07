/**
 * Everything Paths adds to a video page, in one boundary.
 *
 * Kept as a single component so PostPage's own tree stays a one-line change and so there
 * is exactly one place where "Paths failed" is handled. It renders below the existing
 * PostCard and never wraps, replaces or reaches into it — the external video embed, the card and
 * every existing interaction are untouched (§3, §24).
 *
 * TWO PATH SURFACES, NEVER BOTH AT ONCE:
 *
 *   PERSONALIZED  "You are exploring: Working in Portugal"
 *                 A claim about this person. Requires HIGH confidence from accumulated
 *                 behaviour. Wins whenever it exists — it is strictly more informative
 *                 than a topic label, and showing both would be two cards saying almost
 *                 the same thing with different levels of certainty.
 *
 *   THEMATIC      "Explore this topic: Moving to Luxembourg"
 *                 A fact about the video. Works for an account thirty seconds old.
 *                 Shown only when there is no personalized Path to show instead.
 *
 * Priority is therefore: personalized -> thematic -> nothing (§8).
 *
 * ORDER ON SCREEN, deliberately: the Path surface sits directly under the video (it is
 * context for what you are watching), the related rail comes next (it is the continuation
 * of the loop), and the contextual actions come last — so nothing about acting on a Path
 * ever sits between a viewer and the next video.
 */

import { useEffect, useRef } from 'react';
import { useContextualPath, useMyPaths, useRelatedVideos } from '../../hooks/usePaths';
import { flushPathSignals, startVideoWatch } from '../../lib/paths/signals';
import { PathIndicator } from './PathIndicator';
import { ContextualPathCard } from './ContextualPathCard';
import { RelatedVideos } from './RelatedVideos';
import { PathActions } from './PathActions';

interface PathVideoExtrasProps {
  postId: string;
}

export function PathVideoExtras({ postId }: PathVideoExtrasProps) {
  const { result, isLoading } = useRelatedVideos(postId);
  const { paths } = useMyPaths();
  const { contextual } = useContextualPath(postId);

  /**
   * One viewing session per post visit.
   *
   * Measured at the page level rather than inside the player, because the platform embeds
   * the external video as a plain <iframe> with no player API — there is no way to observe playback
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
  const personalizedPath = paths[0];

  // The thematic card is the fallback, not a companion. If personalization has something
  // to say, a topic label underneath it would be redundant at best and would dilute the
  // stronger signal at worst.
  const showContextual = !personalizedPath && contextual.found;

  // Whichever Path surface won supplies the destination for the action buttons. When
  // neither exists there is no context to act on, so no actions are offered.
  const actionSource = personalizedPath
    ? {
        id: personalizedPath.id,
        type: personalizedPath.type,
        country: personalizedPath.destination_country,
        city: personalizedPath.destination_city,
        industry: personalizedPath.industry,
      }
    : showContextual && contextual.path
      ? {
          id: contextual.path.id,
          type: contextual.path.type,
          country: contextual.path.destination_country,
          city: contextual.path.destination_city,
          industry: contextual.path.industry,
        }
      : null;

  return (
    <>
      {personalizedPath && <PathIndicator path={personalizedPath} surface="video_page" />}

      <RelatedVideos
        videos={result.videos}
        isLoading={isLoading}
        personalized={result.personalized}
      />

      {showContextual && <ContextualPathCard contextual={contextual} />}

      {actionSource && (
        <PathActions
          pathId={actionSource.id}
          type={actionSource.type}
          context={{
            country: actionSource.country,
            city: actionSource.city,
            industry: actionSource.industry,
          }}
        />
      )}
    </>
  );
}
