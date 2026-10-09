/**
 * Shorts publishing — the queue that does the work, independent of any screen.
 *
 * The editor hands over a job and closes; from then on the Short is this module's: it is
 * optimised, sent in resumable parts, given its poster and published, while the creator
 * goes on using the app. The tray (ShortsUploadTray) only ever reads the state in store.ts.
 *
 * What makes it survive real phones:
 *  - Offline: nothing is attempted until the device is back online; then it resumes.
 *  - A dropped or suspended request (the app went to the background, the screen locked):
 *    the next attempt re-opens the SAME server session by its idempotency key and sends only
 *    the parts the server does not have. Retries back off, and wake up early the moment the
 *    network returns or the app is shown again.
 *  - A session the server will no longer resume (it expired while the phone slept): a new
 *    one is opened — unless the old one was already being finalised, in which case the
 *    Short exists and is published instead of being uploaded a second time.
 *  - The page itself discarded: the optimised video and the details wait in the outbox
 *    (outbox.ts) and the job carries on the next time the app opens, for the same account.
 *
 * The rules are the server's, unchanged: the video is still optimised before upload by the
 * step the editor provides (prepareShortForUpload), the Worker still measures the bytes, and
 * the database still validates every field. Nothing here can publish what the editor could
 * not.
 */

import { ShortUploadError, abortUpload, capturePosterFrame, startUpload, uploadPoster } from '../shortsUpload';
import { publishShort, shortsErrorMessage } from '../shortsClient';
import {
  OUTBOX_MAX_AGE_MS, deleteOutboxRecord, getOutboxMedia, listOutboxRecords, putOutboxMedia, putOutboxRecord,
  type OutboxMedia, type OutboxRecord, type ShortPublishDraft,
} from './outbox';
import {
  emitShortPublished, getShortPublishJobs, onShortPublishReset, patchShortPublishJob, removeShortPublishJob,
  upsertShortPublishJob, type ShortPublishJob, type ShortPublishStatus,
} from './store';

export type { ShortPublishDraft };

/** Turns the creator's file into the delivery profile. Provided by the editor, which owns that rule. */
export type PrepareStep = (options: { signal: AbortSignal; onProgress: (fraction: number) => void }) => Promise<File>;

/** Share of the progress bar given to optimising; the upload fills the rest up to publishing. */
const OPTIMIZE_SHARE = 0.3;
const UPLOAD_END = 0.95;
/**
 * Upload sessions one job may open before it gives up. Each is a call the Worker rate-limits
 * (20 an hour per account), so this stays well under it even with a few jobs in a row.
 */
export const MAX_SESSION_ATTEMPTS = 8;
const MAX_PUBLISH_ATTEMPTS = 5;
export const RETRY_DELAYS_MS = [1_000, 3_000, 8_000, 15_000, 30_000, 60_000] as const;

export interface PublishDeps {
  startUpload: typeof startUpload;
  uploadPoster: typeof uploadPoster;
  capturePosterFrame: (file: File) => Promise<Blob | null>;
  publishShort: typeof publishShort;
  abortUpload: typeof abortUpload;
  outbox: {
    put: (record: OutboxRecord) => Promise<boolean>;
    putMedia: (id: string, media: OutboxMedia) => Promise<boolean>;
    getMedia: (id: string) => Promise<OutboxMedia | null>;
    list: () => Promise<OutboxRecord[]>;
    delete: (id: string) => Promise<void>;
  };
  isOnline: () => boolean;
  /** Resolves when the device is online (at once if it already is) or the job is cancelled. */
  waitForOnline: (signal: AbortSignal) => Promise<void>;
  /** Resolves after `ms` — or sooner, when the network returns or the app is shown again. */
  waitForRetry: (ms: number, signal: AbortSignal) => Promise<void>;
  now: () => number;
  newId: () => string;
  /**
   * Runs `work` only if no other tab of this app is running the same job; otherwise calls
   * `elsewhere`. With the app open in two tabs both would otherwise resume the same outbox
   * record and send the same Short twice.
   */
  exclusive: (id: string, work: () => Promise<void>, elsewhere: () => void) => Promise<void>;
}

function listenOnce(events: Array<[EventTarget | undefined, string, (() => boolean)?]>, signal: AbortSignal, ms?: number) {
  return new Promise<void>((resolve) => {
    const cleanups: Array<() => void> = [];
    const done = () => {
      cleanups.forEach((cleanup) => cleanup());
      resolve();
    };
    for (const [target, type, accept] of events) {
      if (!target) continue;
      const handler = () => { if (!accept || accept()) done(); };
      target.addEventListener(type, handler);
      cleanups.push(() => target.removeEventListener(type, handler));
    }
    if (ms != null) {
      const timer = setTimeout(done, ms);
      cleanups.push(() => clearTimeout(timer));
    }
    if (signal.aborted) {
      done();
      return;
    }
    signal.addEventListener('abort', done, { once: true });
    cleanups.push(() => signal.removeEventListener('abort', done));
  });
}

const hasWindow = typeof window !== 'undefined';
const browserDeps: PublishDeps = {
  startUpload,
  uploadPoster,
  capturePosterFrame: (file) => capturePosterFrame(file),
  publishShort,
  abortUpload,
  outbox: {
    put: putOutboxRecord,
    putMedia: putOutboxMedia,
    getMedia: getOutboxMedia,
    list: listOutboxRecords,
    delete: deleteOutboxRecord,
  },
  isOnline: () => typeof navigator === 'undefined' || navigator.onLine !== false,
  waitForOnline: (signal) => (typeof navigator === 'undefined' || navigator.onLine !== false
    ? Promise.resolve()
    : listenOnce([[hasWindow ? window : undefined, 'online']], signal)),
  waitForRetry: (ms, signal) => listenOnce([
    [hasWindow ? window : undefined, 'online'],
    [typeof document !== 'undefined' ? document : undefined, 'visibilitychange', () => document.visibilityState === 'visible'],
  ], signal, ms),
  now: () => Date.now(),
  newId: () => crypto.randomUUID(),
  exclusive: async (id, work, elsewhere) => {
    const locks = typeof navigator !== 'undefined'
      ? (navigator as Navigator & { locks?: LockManager }).locks
      : undefined;
    if (!locks) {
      await work();
      return;
    }
    await locks.request(`himmih-short-publish:${id}`, { ifAvailable: true }, async (lock) => {
      if (!lock) elsewhere();
      else await work();
    });
  },
};

let deps: PublishDeps = browserDeps;

interface Entry {
  record: OutboxRecord;
  /** The creator's original file and the step that optimises it — only until it has run. */
  source: File | null;
  prepare: PrepareStep | null;
  prepared: File | null;
  poster: Blob | null;
  controller: AbortController | null;
  cancelled: boolean;
}

const entries = new Map<string, Entry>();
let activeId: string | null = null;
let restoredFor: string | null = null;

class PublishFailure extends Error {
  constructor(readonly key: string, readonly retry = true) {
    super(key);
    this.name = 'PublishFailure';
  }
}
class Cancelled extends Error {
  constructor() {
    super('cancelled');
    this.name = 'Cancelled';
  }
}

const clamp = (value: number) => Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
const errorCode = (error: unknown): string | undefined =>
  (error && typeof error === 'object' && 'code' in error && typeof (error as { code: unknown }).code === 'string')
    ? (error as { code: string }).code || undefined
    : undefined;

/** The request never got an answer: offline, dropped, or the page was suspended mid-flight. */
export function isNetworkError(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  if (error instanceof ShortUploadError) return false;
  const err = error as { name?: string; message?: string; code?: string } | null;
  if (!err) return false;
  if (err.name === 'AbortError') return true;
  return !err.code && /failed to fetch|network|load failed|fetch failed/i.test(err.message ?? '');
}

/** Worth another attempt on its own. A refusal (permission, quota, a rejected file) never is. */
export function isRetryable(error: unknown): boolean {
  if (error instanceof ShortUploadError) {
    // 429: the account hit the hourly limit — hammering it only extends the wait.
    return error.retryable && error.status !== 429;
  }
  return isNetworkError(error);
}

function failureOf(error: unknown): { message: string | null; key: string | null } {
  if (error instanceof PublishFailure) return { message: null, key: error.key };
  if (isNetworkError(error)) return { message: null, key: 'shortsPublishErrNetwork' };
  if (error instanceof ShortUploadError) {
    // The uploader's own "the network failed" carries no status: say it in the creator's language.
    if (error.retryable && error.status == null) return { message: null, key: 'shortsPublishErrNetwork' };
    return { message: error.message, key: null };
  }
  if (errorCode(error)) return { message: shortsErrorMessage(error), key: null };
  if (error instanceof Error && error.message) return { message: error.message, key: null };
  return { message: null, key: 'shortsPublishErrGeneric' };
}

function jobFrom(record: OutboxRecord, patch: Partial<ShortPublishJob>): ShortPublishJob {
  return {
    id: record.id,
    userId: record.userId,
    pageId: record.draft.pageId,
    pageName: record.draft.pageName,
    status: 'queued',
    progress: 0,
    error: null,
    errorKey: null,
    canRetry: false,
    result: null,
    thumbnailUrl: null,
    createdAt: record.createdAt,
    ...patch,
  };
}

function setStatus(id: string, status: ShortPublishStatus, progress?: number) {
  const current = getShortPublishJobs().find((job) => job.id === id);
  if (!current) return;
  if (current.status === status && (progress == null || current.progress === progress)) return;
  patchShortPublishJob(id, progress == null ? { status } : { status, progress });
}

function setProgress(id: string, progress: number) {
  const current = getShortPublishJobs().find((job) => job.id === id);
  // Whole percents only: the tray re-renders on every change, and a 100 MB upload reports often.
  if (!current || Math.round(current.progress * 100) === Math.round(progress * 100)) return;
  patchShortPublishJob(id, { progress });
}

function setThumbnail(id: string, poster: Blob) {
  const current = getShortPublishJobs().find((job) => job.id === id);
  if (!current || current.thumbnailUrl) return;
  patchShortPublishJob(id, { thumbnailUrl: URL.createObjectURL(poster) });
}

const persist = (entry: Entry) => { void deps.outbox.put(entry.record); };

function pump(): void {
  if (activeId) return;
  const next = getShortPublishJobs().find((job) => job.status === 'queued' && entries.has(job.id));
  if (!next) return;
  activeId = next.id;
  void deps.exclusive(next.id, () => run(next.id), () => {
    // Another tab already has it: that tab shows it and finishes it. This one forgets it
    // (but leaves the outbox alone — the record is the other tab's to clear).
    entries.delete(next.id);
    removeShortPublishJob(next.id);
  }).catch(() => undefined).finally(() => {
    activeId = null;
    pump();
  });
}

async function run(id: string): Promise<void> {
  const entry = entries.get(id);
  if (!entry) return;
  const controller = new AbortController();
  entry.controller = controller;
  const { signal } = controller;
  try {
    if (!entry.prepared) {
      if (!entry.prepare || !entry.source) throw new PublishFailure('shortsPublishErrInterrupted', false);
      setStatus(id, 'optimizing', 0);
      const prepared = await entry.prepare({ signal, onProgress: (fraction) => setProgress(id, clamp(fraction) * OPTIMIZE_SHARE) });
      if (signal.aborted) throw new Cancelled();
      entry.prepared = prepared;
      entry.source = null;
      entry.prepare = null;
      if (!entry.poster) {
        entry.poster = await deps.capturePosterFrame(prepared).catch(() => null);
        if (entry.poster) setThumbnail(id, entry.poster);
      }
      // From here the job can outlive this page.
      entry.record.hasMedia = await deps.outbox.putMedia(id, { prepared, poster: entry.poster });
      await deps.outbox.put(entry.record);
    }

    const shortId = await uploadWithResume(entry, signal);

    // Best-effort, as before: a missing poster falls back to the first frame in the feed.
    if (entry.poster) await deps.uploadPoster(shortId, entry.poster).catch(() => false);

    setStatus(id, 'publishing', UPLOAD_END);
    const published = await publishWithRetry(entry, shortId, signal);

    const job = patchShortPublishJob(id, {
      status: 'succeeded', progress: 1, error: null, errorKey: null, canRetry: false,
      result: { shortId, status: published.status },
    });
    entries.delete(id);
    if (job) emitShortPublished(job);
    await deps.outbox.delete(id);
  } catch (error) {
    if (entry.cancelled || error instanceof Cancelled) return;
    const failure = failureOf(error);
    const canRetry = Boolean(entry.prepared) && !(error instanceof PublishFailure && !error.retry);
    patchShortPublishJob(id, { status: 'failed', error: failure.message, errorKey: failure.key, canRetry });
    entry.record.failure = failure.message;
    entry.record.failureKey = failure.key;
    if (canRetry && entry.record.hasMedia) persist(entry);
    else void deps.outbox.delete(id);
  } finally {
    entry.controller = null;
  }
}

async function uploadWithResume(entry: Entry, signal: AbortSignal): Promise<string> {
  const { id } = entry.record;
  const file = entry.prepared as File;
  for (let attempt = 1; ; attempt++) {
    if (!deps.isOnline()) {
      setStatus(id, 'waiting_network');
      await deps.waitForOnline(signal);
    }
    if (signal.aborted) throw new Cancelled();
    setStatus(id, 'uploading');
    try {
      const result = await deps.startUpload({
        file,
        businessPageId: entry.record.draft.pageId,
        idempotencyKey: entry.record.idempotencyKey,
        signal,
        onSession: ({ uploadId, shortId }) => {
          if (entry.record.shortId === shortId && entry.record.uploadId === uploadId) return;
          entry.record.shortId = shortId;
          entry.record.uploadId = uploadId;
          persist(entry);
        },
        onProgress: (progress) => {
          if (progress.phase === 'finalizing' && !entry.record.completeSent) {
            entry.record.completeSent = true;
            persist(entry);
          }
          setProgress(id, OPTIMIZE_SHARE + (UPLOAD_END - OPTIMIZE_SHARE) * clamp(progress.progress));
        },
      });
      return result.shortId;
    } catch (error) {
      if (signal.aborted) throw new Cancelled();
      const code = errorCode(error);
      if (code === 'S0006' || code === 'S0013') {
        // The server will not resume this session any more.
        if (entry.record.completeSent && entry.record.shortId) {
          // It was being finalised when the answer was lost: the Short is there. Publish it
          // rather than upload it a second time.
          return entry.record.shortId;
        }
        // It expired unfinished (a long time in the background): open a new one.
        entry.record.idempotencyKey = deps.newId();
        entry.record.shortId = null;
        entry.record.uploadId = null;
        entry.record.completeSent = false;
        persist(entry);
        if (attempt < MAX_SESSION_ATTEMPTS) continue;
        throw error;
      }
      if (!isRetryable(error) || attempt >= MAX_SESSION_ATTEMPTS) throw error;
      setStatus(id, deps.isOnline() ? 'retrying' : 'waiting_network');
      await deps.waitForRetry(RETRY_DELAYS_MS[Math.min(attempt - 1, RETRY_DELAYS_MS.length - 1)], signal);
    }
  }
}

async function publishWithRetry(entry: Entry, shortId: string, signal: AbortSignal) {
  const { id, draft } = entry.record;
  for (let attempt = 1; ; attempt++) {
    if (!deps.isOnline()) {
      setStatus(id, 'waiting_network');
      await deps.waitForOnline(signal);
    }
    if (signal.aborted) throw new Cancelled();
    setStatus(id, 'publishing');
    try {
      // shorts_publish is idempotent: a repeat after a lost answer returns the same result.
      return await deps.publishShort({
        shortId,
        caption: draft.caption,
        category: draft.category,
        countryId: null,
        visibility: draft.visibility,
        language: null,
        hashtags: draft.hashtags,
        routePhrase: draft.routePhrase,
      });
    } catch (error) {
      if (signal.aborted) throw new Cancelled();
      if (!isNetworkError(error) || attempt >= MAX_PUBLISH_ATTEMPTS) throw error;
      setStatus(id, deps.isOnline() ? 'retrying' : 'waiting_network');
      await deps.waitForRetry(RETRY_DELAYS_MS[Math.min(attempt - 1, RETRY_DELAYS_MS.length - 1)], signal);
    }
  }
}

/**
 * Starts publishing a Short in the background. Returns at once; the job's progress and
 * outcome are in store.ts for whatever screen is open.
 */
export function enqueueShortPublish(input: {
  userId: string;
  source: File;
  prepare: PrepareStep;
  draft: ShortPublishDraft;
}): string {
  const id = deps.newId();
  const record: OutboxRecord = {
    id,
    userId: input.userId,
    createdAt: deps.now(),
    draft: input.draft,
    idempotencyKey: deps.newId(),
    shortId: null,
    uploadId: null,
    completeSent: false,
    hasMedia: false,
    failure: null,
    failureKey: null,
  };
  entries.set(id, {
    record, source: input.source, prepare: input.prepare, prepared: null, poster: null, controller: null, cancelled: false,
  });
  upsertShortPublishJob(jobFrom(record, { status: 'queued' }));
  // Recorded before any work, so a page discarded mid-optimisation is reported, not forgotten.
  void deps.outbox.put(record);
  // The poster first: the tray shows the video at once, and this frame becomes the Short's poster.
  void deps.capturePosterFrame(input.source).then((poster) => {
    const entry = entries.get(id);
    if (!poster || !entry || entry.poster) return;
    entry.poster = poster;
    setThumbnail(id, poster);
  }).catch(() => undefined);
  pump();
  return id;
}

/** Stops a job and releases what the server holds for it. */
export function cancelShortPublish(id: string): void {
  const entry = entries.get(id);
  if (entry) {
    entry.cancelled = true;
    entry.controller?.abort();
    // A finalised upload is a Short waiting to be published, not a session to release.
    if (entry.record.uploadId && !entry.record.completeSent) void deps.abortUpload(entry.record.uploadId);
    entries.delete(id);
  }
  removeShortPublishJob(id);
  void deps.outbox.delete(id);
}

/** Tries a failed job again, from where it stopped (the optimised video is reused). */
export function retryShortPublish(id: string): void {
  const entry = entries.get(id);
  if (!entry || !entry.prepared) return;
  entry.record.failure = null;
  entry.record.failureKey = null;
  persist(entry);
  patchShortPublishJob(id, { status: 'queued', error: null, errorKey: null, canRetry: false });
  pump();
}

/** Clears a finished or failed job from the tray (and the device). */
export function dismissShortPublish(id: string): void {
  const job = getShortPublishJobs().find((item) => item.id === id);
  if (job && job.status !== 'succeeded' && job.status !== 'failed') return;
  entries.delete(id);
  removeShortPublishJob(id);
  void deps.outbox.delete(id);
}

/**
 * Picks up what a previous visit left in the outbox — for this account only. Other
 * accounts' records and anything older than a day are deleted unread.
 */
export async function restoreShortPublishJobs(userId: string): Promise<void> {
  if (!userId || restoredFor === userId) return;
  restoredFor = userId;
  const records = await deps.outbox.list();
  for (const record of records) {
    if (entries.has(record.id) || getShortPublishJobs().some((job) => job.id === record.id)) continue;
    if (record.userId !== userId || deps.now() - record.createdAt > OUTBOX_MAX_AGE_MS) {
      await deps.outbox.delete(record.id);
      continue;
    }
    const media = record.hasMedia ? await deps.outbox.getMedia(record.id) : null;
    if (!media) {
      // Stopped while the video was still being optimised: there is nothing to resume with.
      // Shown once, so the creator knows to publish it again.
      upsertShortPublishJob(jobFrom(record, { status: 'failed', errorKey: 'shortsPublishErrInterrupted', canRetry: false }));
      await deps.outbox.delete(record.id);
      continue;
    }
    entries.set(record.id, {
      record,
      source: null,
      prepare: null,
      prepared: new File([media.prepared], 'short.mp4', { type: 'video/mp4' }),
      poster: media.poster,
      controller: null,
      cancelled: false,
    });
    const thumbnailUrl = media.poster ? URL.createObjectURL(media.poster) : null;
    upsertShortPublishJob(jobFrom(record, record.failure || record.failureKey
      ? { status: 'failed', error: record.failure, errorKey: record.failureKey, canRetry: true, thumbnailUrl }
      : { status: 'queued', progress: OPTIMIZE_SHARE, thumbnailUrl }));
  }
  pump();
}

// Sign-out: the old account's work stops here (store.resetShortPublishJobs).
onShortPublishReset(() => {
  entries.forEach((entry) => {
    entry.cancelled = true;
    entry.controller?.abort();
  });
  entries.clear();
  restoredFor = null;
});

/** Tests only: swap the network, the clock and storage for fakes. */
export function configureShortPublishQueueForTests(overrides: Partial<PublishDeps> | null): void {
  entries.forEach((entry) => entry.controller?.abort());
  entries.clear();
  activeId = null;
  restoredFor = null;
  deps = overrides ? { ...browserDeps, ...overrides } : browserDeps;
}
