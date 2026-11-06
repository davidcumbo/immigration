import { Suspense, lazy, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { closeStory, getStoryOpen, subscribeStoryOpen } from '../lib/storyOpen';
import { storyByIdQuery } from '../lib/storyById';

// Fetched the first time a story is asked for (or ahead of it, the moment one is published:
// components/publish/PublishSlot.tsx), never with the app shell.
const StoryLightbox = lazy(() => import('./StoryLightbox').then((m) => ({ default: m.StoryLightbox })));

/** One story has no other story to turn to. */
const stayOnStory = () => {};

/**
 * Shows the story asked for through lib/storyOpen.ts in the platform's one story viewer
 * (StoryLightbox, the same the Home stories open), over whatever screen the member is on: no
 * page in between. Closing it leaves the member exactly where they were; leaving that screen
 * (Back, a link) closes it, so it never stays open over the next page.
 *
 * The story is read by id (lib/storyById.ts) — held already when it was just published, from the
 * prefetch made at that moment. A video story plays through the viewer's own playback tokens; until
 * its token comes, the viewer shows its poster (StoryVideo), never a black frame.
 */
export function StoryOpenHost() {
  const request = useSyncExternalStore(subscribeStoryOpen, getStoryOpen, getStoryOpen);
  const { t } = useLanguage();
  const { addToast } = useToast();
  const { key: locationKey } = useLocation();

  const { data: story, status, fetchStatus } = useQuery({
    ...storyByIdQuery(request?.id ?? '', { justPublished: request?.justPublished }),
    enabled: request !== null,
  });

  // Not there for this reader (expired, deleted, blocked) or not reachable: said once, and closed —
  // by the answer to this request, never by an earlier one held for the same id while it is asked again.
  const missing = request !== null && fetchStatus === 'idle' && (status === 'error' || (status === 'success' && !story));
  useEffect(() => {
    if (!missing) return;
    addToast(t('storyNoLongerAvailable'), 'info');
    closeStory();
  }, [missing, addToast, t]);

  // A new screen closes it. (The first run, on mount, finds nothing open.)
  useEffect(() => {
    closeStory();
  }, [locationKey]);

  const shown = request && story && story.id === request.id ? story : null;
  const stories = useMemo(() => (shown ? [shown] : []), [shown]);

  // Mounted from the first request on, so a close plays the viewer's own exit animation.
  const used = useRef(false);
  if (request) used.current = true;
  if (!used.current) return null;

  return (
    <Suspense fallback={null}>
      <StoryLightbox
        stories={stories}
        activeId={shown?.id ?? null}
        onActiveIdChange={stayOnStory}
        onClose={closeStory}
      />
    </Suspense>
  );
}
