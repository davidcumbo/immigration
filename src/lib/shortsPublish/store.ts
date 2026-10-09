/**
 * Shorts publishing — the state every screen can see.
 *
 * Publishing a Short outlives the screen that started it: the creator taps publish, the
 * editor closes, and the work carries on while they browse, switch apps or lock the phone.
 * This module is the one place that state lives. It is deliberately tiny and free of any
 * upload or React code, because the app shell imports it on every page to decide whether
 * there is anything to show at all; the machinery that does the work (queue.ts) and the
 * tray that shows it are loaded only when there is.
 */

export type ShortPublishStatus =
  | 'queued'
  | 'optimizing'
  | 'uploading'
  /** The device is offline: nothing is attempted until it is back. */
  | 'waiting_network'
  /** A request failed in a way worth repeating; the next attempt resumes where this one stopped. */
  | 'retrying'
  | 'publishing'
  | 'succeeded'
  | 'failed';

export interface ShortPublishJob {
  id: string;
  userId: string;
  pageId: string;
  pageName: string | null;
  status: ShortPublishStatus;
  /** 0..1 across the whole job: optimising, sending and publishing as one bar. */
  progress: number;
  /** Why it failed, in words the creator can act on: the server's own message… */
  error: string | null;
  /** …or one of ours, as an i18n key the tray translates. */
  errorKey: string | null;
  /** Whether "try again" can work — the optimised video is still on this device. */
  canRetry: boolean;
  result: { shortId: string; status: string } | null;
  /** Object URL of the poster frame, for the tray's thumbnail. */
  thumbnailUrl: string | null;
  createdAt: number;
}

export const ACTIVE_STATUSES: ReadonlySet<ShortPublishStatus> = new Set([
  'queued', 'optimizing', 'uploading', 'waiting_network', 'retrying', 'publishing',
]);

export const isActiveJob = (job: Pick<ShortPublishJob, 'status'>) => ACTIVE_STATUSES.has(job.status);

let jobs: readonly ShortPublishJob[] = [];
const listeners = new Set<() => void>();
const publishedListeners = new Set<(job: ShortPublishJob) => void>();
const resetHandlers = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

export function getShortPublishJobs(): readonly ShortPublishJob[] {
  return jobs;
}

export function subscribeShortPublishJobs(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function upsertShortPublishJob(job: ShortPublishJob): void {
  const index = jobs.findIndex((item) => item.id === job.id);
  jobs = index === -1 ? [...jobs, job] : jobs.map((item, i) => (i === index ? job : item));
  notify();
}

export function patchShortPublishJob(id: string, patch: Partial<ShortPublishJob>): ShortPublishJob | null {
  const current = jobs.find((item) => item.id === id);
  if (!current) return null;
  const next = { ...current, ...patch };
  upsertShortPublishJob(next);
  return next;
}

export function removeShortPublishJob(id: string): void {
  const current = jobs.find((item) => item.id === id);
  if (!current) return;
  if (current.thumbnailUrl) URL.revokeObjectURL(current.thumbnailUrl);
  jobs = jobs.filter((item) => item.id !== id);
  notify();
}

/** Fired once per Short that went live (or into review): feeds refresh on it. */
export function onShortPublished(listener: (job: ShortPublishJob) => void): () => void {
  publishedListeners.add(listener);
  return () => { publishedListeners.delete(listener); };
}

export function emitShortPublished(job: ShortPublishJob): void {
  publishedListeners.forEach((listener) => {
    try {
      listener(job);
    } catch {
      // A screen that fails to refresh must not stop the others from hearing about it.
    }
  });
}

/** The queue registers here so a sign-out can stop work that belongs to the old account. */
export function onShortPublishReset(handler: () => void): () => void {
  resetHandlers.add(handler);
  return () => { resetHandlers.delete(handler); };
}

/** Sign-out: stops every running job and forgets them all. */
export function resetShortPublishJobs(): void {
  resetHandlers.forEach((handler) => handler());
  jobs.forEach((job) => { if (job.thumbnailUrl) URL.revokeObjectURL(job.thumbnailUrl); });
  jobs = [];
  notify();
}
