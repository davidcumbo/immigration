import { Suspense, lazy, useState, useSyncExternalStore } from 'react';
import { getShortPublishJobs, subscribeShortPublishJobs } from '../../lib/shortsPublish/store';
import { hasOutboxFlag } from '../../lib/shortsPublish/outbox';

// The editor fetches this chunk while it is open (ShortComposer), so a Short published with
// no network still has its tray. Should it ever fail to load, nothing is shown — the job still
// runs, and the app around it must never fall over for the sake of a progress card.
const ShortsUploadTray = lazy(() => import('./ShortsUploadTray').catch(() => ({ default: () => null })));

/**
 * Where a Short being published shows up, on every screen of the app.
 *
 * Mounted by the app shell for signed-in users, and costs nothing until there is something
 * to show: the tray (and the publishing machinery behind it) is fetched only when a job
 * exists in this tab, or when a previous visit left one in the device's outbox.
 */
export function ShortsUploadSlot({ userId }: { userId: string }) {
  const jobs = useSyncExternalStore(subscribeShortPublishJobs, getShortPublishJobs, getShortPublishJobs);
  // Read once per mount: the flag only says "look in the outbox", the tray does the looking.
  const [pending] = useState(hasOutboxFlag);
  if (jobs.length === 0 && !pending) return null;
  return (
    <Suspense fallback={null}>
      <ShortsUploadTray userId={userId} restore={pending} />
    </Suspense>
  );
}
