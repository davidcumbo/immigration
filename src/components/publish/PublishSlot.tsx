import { Suspense, lazy, useEffect, useState, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { getPublishJobs, onPublished, subscribePublishJobs } from '../../lib/publishQueue/store';
import { hasOutboxFlag } from '../../lib/publishQueue/outbox';
import { storyByIdQuery } from '../../lib/storyById';

// The editors fetch this chunk while they are open (ShortComposer, StoryComposer), so a Short
// or a story published with no network still has its tray. Should it ever fail to load,
// nothing is shown — the job still runs, and the app around it must never fall over for the
// sake of a progress card.
const PublishTray = lazy(() => import('./PublishTray').catch(() => ({ default: () => null })));

/**
 * Where a Short or a story being published shows up, on every screen of the app.
 *
 * Mounted by the app shell for signed-in users, and costs nothing until there is something
 * to show: the tray (and the publishing machinery behind it) is fetched only when a job
 * exists in this tab, or when a previous visit left one in the device's outbox.
 */
export function PublishSlot({ userId }: { userId: string }) {
  const jobs = useSyncExternalStore(subscribePublishJobs, getPublishJobs, getPublishJobs);
  const queryClient = useQueryClient();
  // A story published in the background lands in both surfaces that read stories — the
  // /turismo grid and the feed's strip — whichever screen the creator is on by then. Here and
  // not in the tray: this part is always loaded, so it cannot miss the moment.
  useEffect(() => onPublished((job) => {
    if (job.kind !== 'story') return;
    void queryClient.invalidateQueries({ queryKey: ['turismo-posts'] });
    void queryClient.invalidateQueries({ queryKey: ['turismo-stories-strip'] });
    // The tray's "Ver" opens this very story in the viewer (components/StoryOpenHost.tsx): the
    // story and the viewer are fetched now, so the tap shows it at once.
    if (!job.result) return;
    void queryClient.prefetchQuery(storyByIdQuery(job.result.id, { justPublished: true }));
    void import('../StoryLightbox').catch(() => undefined);
  }), [queryClient]);
  // Read once per mount: the flag only says "look in the outbox", the tray does the looking.
  const [pending] = useState(hasOutboxFlag);
  if (jobs.length === 0 && !pending) return null;
  return (
    <Suspense fallback={null}>
      <PublishTray userId={userId} restore={pending} />
    </Suspense>
  );
}
