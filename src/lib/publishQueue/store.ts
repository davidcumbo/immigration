/**
 * Background publishing — the state every screen can see.
 *
 * Publishing a Short or a story outlives the screen that started it: the creator taps
 * publish, the editor closes, and the work carries on while they browse, switch apps or lock
 * the phone. This module is the one place that state lives. It is deliberately tiny and free
 * of any upload or React code, because the app shell imports it on every page to decide
 * whether there is anything to show at all; the machinery that does the work (engine.ts) and
 * the tray that shows it are loaded only when there is.
 */

export type PublishKind = 'short' | 'story';

export type PublishStatus =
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

export interface PublishJob {
  id: string;
  userId: string;
  kind: PublishKind;
  /** The business page a Short is published by; null for a story. */
  pageId: string | null;
  /** Who it is published as, when that is worth saying (the page's name). */
  label: string | null;
  status: PublishStatus;
  /** 0..1 across the whole job: optimising, sending and publishing as one bar. */
  progress: number;
  /** Why it failed, in words the creator can act on: the server's own message… */
  error: string | null;
  /** …or one of ours, as an i18n key the tray translates. */
  errorKey: string | null;
  /** Whether "try again" can work — what is being published is still on this device. */
  canRetry: boolean;
  /** The published Short or story, and its status ('published', or in review). */
  result: {
    id: string;
    status: string;
    mediaUrl?: string | null;
    description?: string | null;
    mediaType?: string | null;
  } | null;
  /** Object URL of the frame or picture, for the tray's thumbnail. */
  thumbnailUrl: string | null;
  createdAt: number;
}

export const ACTIVE_STATUSES: ReadonlySet<PublishStatus> = new Set([
  'queued', 'optimizing', 'uploading', 'waiting_network', 'retrying', 'publishing',
]);

export const isActiveJob = (job: Pick<PublishJob, 'status'>) => ACTIVE_STATUSES.has(job.status);

let jobs: readonly PublishJob[] = [];
const listeners = new Set<() => void>();
const publishedListeners = new Set<(job: PublishJob) => void>();
const resetHandlers = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

export function getPublishJobs(): readonly PublishJob[] {
  return jobs;
}

export function subscribePublishJobs(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function upsertPublishJob(job: PublishJob): void {
  const index = jobs.findIndex((item) => item.id === job.id);
  jobs = index === -1 ? [...jobs, job] : jobs.map((item, i) => (i === index ? job : item));
  notify();
}

export function patchPublishJob(id: string, patch: Partial<PublishJob>): PublishJob | null {
  const current = jobs.find((item) => item.id === id);
  if (!current) return null;
  const next = { ...current, ...patch };
  upsertPublishJob(next);
  return next;
}

export function removePublishJob(id: string): void {
  const current = jobs.find((item) => item.id === id);
  if (!current) return;
  if (current.thumbnailUrl) URL.revokeObjectURL(current.thumbnailUrl);
  jobs = jobs.filter((item) => item.id !== id);
  notify();
}

/** Fired once per Short or story that went live (or into review): feeds refresh on it. */
export function onPublished(listener: (job: PublishJob) => void): () => void {
  publishedListeners.add(listener);
  return () => { publishedListeners.delete(listener); };
}

export function emitPublished(job: PublishJob): void {
  publishedListeners.forEach((listener) => {
    try {
      listener(job);
    } catch {
      // A screen that fails to refresh must not stop the others from hearing about it.
    }
  });
}

/** The engine registers here so a sign-out can stop work that belongs to the old account. */
export function onPublishReset(handler: () => void): () => void {
  resetHandlers.add(handler);
  return () => { resetHandlers.delete(handler); };
}

/** Sign-out: stops every running job and forgets them all. */
export function resetPublishJobs(): void {
  resetHandlers.forEach((handler) => handler());
  jobs.forEach((job) => { if (job.thumbnailUrl) URL.revokeObjectURL(job.thumbnailUrl); });
  jobs = [];
  notify();
}
