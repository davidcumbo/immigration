/**
 * Background publishing — the engine that does the work, independent of any screen.
 *
 * An editor (the Shorts composer, the story composer) hands over a job and closes; from then
 * on it is this module's: optimised if it still needs to be, sent, published, while the
 * creator goes on using the app. The tray (components/publish/PublishTray) only ever reads the
 * state in store.ts. What each kind of job sends lives in its driver (shortJob.ts,
 * storyJob.ts); what makes every kind survive real phones lives here:
 *
 *  - Offline: nothing is attempted until the device is back online; then it resumes.
 *  - A dropped or suspended request (the app went to the background, the screen locked):
 *    the step is repeated — with back-off that wakes up early the moment the network returns
 *    or the app is shown again — and every step is safe to repeat (see the drivers).
 *  - The page itself discarded: what is being published and the details wait in the outbox
 *    (outbox.ts) and the job carries on the next time the app opens, for the same account.
 *  - Two tabs: a Web Lock lets only one of them run a given job.
 *  - One job at a time, in order: a phone's upstream is the bottleneck, and two uploads
 *    sharing it would each take twice as long.
 *
 * The rules are the server's, unchanged: a video is still optimised before upload by the step
 * the editor provides (prepareShortForUpload / prepareStoryVideo), pictures go through the one
 * upload path (uploadToR2, which compresses), the Worker still measures the bytes, and the
 * database still validates every field. Nothing here can publish what the editors could not.
 */

import { abortUpload, capturePosterFrame, startUpload, uploadPoster } from '../shortsUpload';
import { publishShort, shortsErrorMessage } from '../shortsClient';
import {
  abortStoryUpload, publishUploadedStoryVideo, uploadStoryPoster, uploadStoryVideo,
} from '../storyVideoUpload';
import { MediaUploadError } from '../resumableUpload';
import { captureStoryPosition } from '../turismoStoriesClient';
import { uploadToR2 } from '../storage';
import { supabase } from '../supabase';
import {
  OUTBOX_MAX_AGE_MS, deleteOutboxRecord, getOutboxMedia, listOutboxRecords, putOutboxMedia, putOutboxRecord,
  type OutboxRecord, type ShortPublishDraft, type StoryPublishDraft,
} from './outbox';
import {
  emitPublished, getPublishJobs, onPublishReset, patchPublishJob, removePublishJob, upsertPublishJob,
  type PublishJob, type PublishKind, type PublishStatus,
} from './store';
import { Cancelled, PublishFailure, clamp, errorCode, isNetworkError, isRetryable, retryDelay } from './errors';
import { SHORT_OPTIMIZE_SHARE, runShort } from './shortJob';
import { STORY_OPTIMIZE_SHARE, runStory } from './storyJob';
import type { JobContext, PublishDeps } from './types';

export type { PublishDeps, ShortPublishDraft, StoryPublishDraft };
export { isNetworkError, isRetryable };
export { MAX_SESSION_ATTEMPTS } from './shortJob';
export { RETRY_DELAYS_MS } from './errors';

/** Turns the creator's file into what is uploaded. Provided by the editor, which owns that rule. */
export type PrepareStep = (options: { signal: AbortSignal; onProgress: (fraction: number) => void }) =>
  Promise<{ main: File; poster?: Blob | null }>;

const MAX_STEP_ATTEMPTS = 5;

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
    await locks.request(`himmih-publish:${id}`, { ifAvailable: true }, async (lock) => {
      if (!lock) elsewhere();
      else await work();
    });
  },
  capturePosterFrame: (file) => capturePosterFrame(file),

  startUpload,
  uploadPoster,
  publishShort,
  abortUpload,

  uploadStoryVideo,
  uploadStoryPoster,
  publishStoryVideo: publishUploadedStoryVideo,
  abortStoryUpload,
  captureStoryPosition,
  // `stories`, never `publicity-screens`: story media needs its own prefix for the R2
  // lifecycle rule to expire it (docs/story-media-lifecycle.md).
  uploadStoryImage: async (file) => (await uploadToR2('stories', file, { filename: file.name })).url,
  insertStory: async (row) => {
    const { error } = await supabase.from('turismo_posts').insert({
      id: row.id,
      user_id: row.userId,
      media_url: row.mediaUrl,
      description: row.description,
      ...(row.mediaType === 'poll' ? { media_type: 'poll' } : {}),
      latitude: row.position?.latitude ?? null,
      longitude: row.position?.longitude ?? null,
    });
    if (error) throw error;
  },
  createStoryPoll: async (storyId, params) => {
    const { error } = await supabase.rpc('create_poll', {
      // Genuinely null at the DB level (create_poll requires exactly one of
      // p_post_id/p_story_id) — the generated RPC type just doesn't know that.
      p_post_id: null as unknown as string,
      p_story_id: storyId,
      ...params,
    });
    if (error) throw error;
  },
};

let deps: PublishDeps = browserDeps;

interface Entry {
  record: OutboxRecord;
  /** The step that produces `main` — only until it has run. */
  prepare: PrepareStep | null;
  /** The optimised video, or the picture. */
  main: File | null;
  poster: Blob | null;
  controller: AbortController | null;
  cancelled: boolean;
}

const entries = new Map<string, Entry>();
let activeId: string | null = null;
let restoredFor: string | null = null;

const optimizeShare = (kind: PublishKind) => (kind === 'short' ? SHORT_OPTIMIZE_SHARE : STORY_OPTIMIZE_SHARE);

function failureOf(error: unknown, kind: PublishKind): { message: string | null; key: string | null } {
  if (error instanceof PublishFailure) return { message: null, key: error.key };
  if (error instanceof MediaUploadError) {
    // The uploader's own "the network failed" carries no status: say it in the creator's language.
    if (error.retryable && error.status == null) return { message: null, key: 'shortsPublishErrNetwork' };
    // Worker image refusals keep their Portuguese wording in the tray (not "ligação falhou").
    return { message: error.message, key: null };
  }
  if (isNetworkError(error)) return { message: null, key: 'shortsPublishErrNetwork' };
  if (kind === 'short') {
    if (errorCode(error)) return { message: shortsErrorMessage(error), key: null };
    if (error instanceof Error && error.message) return { message: error.message, key: null };
  }
  // Pass through actionable upload wording (type / magic bytes / storage / dimensions);
  // only collapse opaque database errors into the generic story sentence.
  if (kind === 'story' && error instanceof Error && error.message) {
    if (/match its type|Unsupported|storage_unavailable|too large|demasiado|não foi possível|File content|dimensões|otimizar|JPEG|PNG|WebP|imagem|proteção da rede|edge_blocked|upload_failed/i.test(error.message)) {
      return { message: error.message, key: null };
    }
  }
  return { message: null, key: kind === 'story' ? 'storyPublishErrGeneric' : 'shortsPublishErrGeneric' };
}

function jobFrom(record: OutboxRecord, patch: Partial<PublishJob>): PublishJob {
  return {
    id: record.id,
    userId: record.userId,
    kind: record.kind,
    pageId: record.short?.pageId ?? null,
    label: record.short?.pageName ?? null,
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

function setStatus(id: string, status: PublishStatus, progress?: number) {
  const current = getPublishJobs().find((job) => job.id === id);
  if (!current) return;
  if (current.status === status && (progress == null || current.progress === progress)) return;
  patchPublishJob(id, progress == null ? { status } : { status, progress });
}

function setProgress(id: string, progress: number) {
  const current = getPublishJobs().find((job) => job.id === id);
  // Whole percents only: the tray re-renders on every change, and a 100 MB upload reports often.
  if (!current || Math.round(current.progress * 100) === Math.round(progress * 100)) return;
  patchPublishJob(id, { progress });
}

function setThumbnail(id: string, image: Blob) {
  const current = getPublishJobs().find((job) => job.id === id);
  if (!current || current.thumbnailUrl) return;
  patchPublishJob(id, { thumbnailUrl: URL.createObjectURL(image) });
}

const persist = (entry: Entry) => { void deps.outbox.put(entry.record); };

/** From here the job can outlive this page. */
async function persistMedia(entry: Entry): Promise<void> {
  if (!entry.main) return;
  entry.record.hasMedia = await deps.outbox.putMedia(entry.record.id, { main: entry.main, poster: entry.poster });
  await deps.outbox.put(entry.record);
}

function pump(): void {
  if (activeId) return;
  const next = getPublishJobs().find((job) => job.status === 'queued' && entries.has(job.id));
  if (!next) return;
  activeId = next.id;
  void deps.exclusive(next.id, () => run(next.id), () => {
    // Another tab already has it: that tab shows it and finishes it. This one forgets it
    // (but leaves the outbox alone — the record is the other tab's to clear).
    entries.delete(next.id);
    removePublishJob(next.id);
  }).catch(() => undefined).finally(() => {
    activeId = null;
    pump();
  });
}

function contextFor(entry: Entry, signal: AbortSignal): JobContext {
  const { id } = entry.record;
  const ctx: JobContext = {
    id,
    record: entry.record,
    main: entry.main as File,
    poster: entry.poster,
    signal,
    deps,
    setStatus: (status, progress) => setStatus(id, status, progress),
    setProgress: (progress) => setProgress(id, progress),
    persist: () => persist(entry),
    retry: async (step, options = {}) => {
      const attempts = options.attempts ?? MAX_STEP_ATTEMPTS;
      for (let attempt = 1; ; attempt++) {
        if (!deps.isOnline()) {
          setStatus(id, 'waiting_network');
          await deps.waitForOnline(signal);
        }
        if (signal.aborted) throw new Cancelled();
        if (options.status) setStatus(id, options.status);
        try {
          return await step();
        } catch (error) {
          if (signal.aborted) throw new Cancelled();
          if (!isRetryable(error) || attempt >= attempts) throw error;
          setStatus(id, deps.isOnline() ? 'retrying' : 'waiting_network');
          await deps.waitForRetry(retryDelay(attempt), signal);
        }
      }
    },
  };
  return ctx;
}

async function run(id: string): Promise<void> {
  const entry = entries.get(id);
  if (!entry) return;
  const { kind } = entry.record;
  const controller = new AbortController();
  entry.controller = controller;
  const { signal } = controller;
  try {
    if (!entry.main) {
      if (!entry.prepare) throw new PublishFailure('shortsPublishErrInterrupted', false);
      setStatus(id, 'optimizing', 0);
      const share = optimizeShare(kind);
      const prepared = await entry.prepare({ signal, onProgress: (fraction) => setProgress(id, clamp(fraction) * share) });
      if (signal.aborted) throw new Cancelled();
      entry.main = prepared.main;
      entry.prepare = null;
      if (prepared.poster && !entry.poster) entry.poster = prepared.poster;
      if (!entry.poster && kind === 'short') entry.poster = await deps.capturePosterFrame(prepared.main).catch(() => null);
      if (entry.poster) setThumbnail(id, entry.poster);
      await persistMedia(entry);
    }

    const result = kind === 'short'
      ? await runShort(contextFor(entry, signal))
      : await runStory(contextFor(entry, signal));

    const job = patchPublishJob(id, {
      status: 'succeeded', progress: 1, error: null, errorKey: null, canRetry: false, result,
    });
    entries.delete(id);
    if (job) emitPublished(job);
    await deps.outbox.delete(id);
  } catch (error) {
    if (entry.cancelled || error instanceof Cancelled) return;
    const failure = failureOf(error, kind);
    const canRetry = Boolean(entry.main) && !(error instanceof PublishFailure && !error.retry);
    patchPublishJob(id, { status: 'failed', error: failure.message, errorKey: failure.key, canRetry });
    entry.record.failure = failure.message;
    entry.record.failureKey = failure.key;
    if (canRetry && entry.record.hasMedia) persist(entry);
    else void deps.outbox.delete(id);
  } finally {
    entry.controller = null;
  }
}

function enqueue(record: OutboxRecord, options: {
  main?: File | null;
  prepare?: PrepareStep | null;
  poster?: Blob | null;
  /** A video to take the tray's thumbnail (and a Short's poster) from while it is prepared. */
  thumbnailFrom?: File | null;
}): string {
  // A new upload replaces failed cards in the tray (owner 2026-11-30): retry/close stay
  // on a failure until the creator starts another post over them.
  for (const job of getPublishJobs()) {
    if (job.status === 'failed') dismissPublish(job.id);
  }
  const entry: Entry = {
    record,
    prepare: options.prepare ?? null,
    main: options.main ?? null,
    poster: options.poster ?? null,
    controller: null,
    cancelled: false,
  };
  entries.set(record.id, entry);
  upsertPublishJob(jobFrom(record, { status: 'queued' }));
  const thumbnail = entry.poster ?? (record.story && record.story.type !== 'video' ? entry.main : null);
  if (thumbnail) setThumbnail(record.id, thumbnail);
  // Recorded before any work, so a page discarded mid-optimisation is reported, not forgotten.
  void deps.outbox.put(record);
  if (entry.main) void persistMedia(entry);
  if (options.thumbnailFrom) {
    void deps.capturePosterFrame(options.thumbnailFrom).then((poster) => {
      const current = entries.get(record.id);
      if (!poster || !current || current.poster) return;
      current.poster = poster;
      setThumbnail(record.id, poster);
    }).catch(() => undefined);
  }
  pump();
  return record.id;
}

function newRecord(kind: PublishKind, userId: string): OutboxRecord {
  return {
    id: deps.newId(),
    userId,
    createdAt: deps.now(),
    kind,
    idempotencyKey: deps.newId(),
    resourceId: null,
    uploadId: null,
    completeSent: false,
    hasMedia: false,
    failure: null,
    failureKey: null,
    short: null,
    story: null,
  };
}

/**
 * Starts publishing a Short in the background. Returns at once; the job's progress and
 * outcome are in store.ts for whatever screen is open.
 */
export function enqueueShortPublish(input: {
  userId: string;
  source: File;
  /** The editor's optimisation step (prepareShortForUpload); only what it returns is uploaded. */
  prepare: (options: { signal: AbortSignal; onProgress: (fraction: number) => void }) => Promise<File>;
  draft: ShortPublishDraft;
}): string {
  const record = newRecord('short', input.userId);
  record.short = input.draft;
  return enqueue(record, {
    prepare: async (options) => ({ main: await input.prepare(options) }),
    // The poster first: the tray shows the video at once, and this frame becomes the Short's poster.
    thumbnailFrom: input.source,
  });
}

/**
 * Starts publishing a story in the background. A picture story arrives finished (`main`);
 * a video story brings the step that optimises it (`prepare`), possibly already under way in
 * the editor.
 */
export function enqueueStoryPublish(input: {
  userId: string;
  type: StoryPublishDraft['type'];
  description: string;
  poll?: StoryPublishDraft['poll'];
  main?: File;
  prepare?: PrepareStep;
  /** Tray thumb while `prepare` still paints the final picture. */
  thumbnailFrom?: File | null;
}): string {
  const record = newRecord('story', input.userId);
  record.story = {
    type: input.type,
    description: input.description,
    filename: input.main?.name ?? 'story.mp4',
    positionAsked: false,
    position: null,
    rowId: deps.newId(),
    mediaUrl: null,
    inserted: false,
    poll: input.poll ?? null,
    pollDone: false,
    posterUploaded: false,
  };
  return enqueue(record, {
    main: input.main ?? null,
    prepare: input.prepare ?? null,
    thumbnailFrom: input.thumbnailFrom ?? null,
  });
}

/** Stops a job and releases what the server holds for it. */
export function cancelPublish(id: string): void {
  const entry = entries.get(id);
  if (entry) {
    entry.cancelled = true;
    entry.controller?.abort();
    // A finalised upload is a draft waiting to be published, not a session to release.
    const { uploadId, completeSent, kind } = entry.record;
    if (uploadId && !completeSent) void (kind === 'short' ? deps.abortUpload(uploadId) : deps.abortStoryUpload(uploadId));
    entries.delete(id);
  }
  removePublishJob(id);
  void deps.outbox.delete(id);
}

/** Tries a failed job again, from where it stopped (nothing done already is done again). */
export function retryPublish(id: string): void {
  const entry = entries.get(id);
  if (!entry || !entry.main) return;
  entry.record.failure = null;
  entry.record.failureKey = null;
  persist(entry);
  patchPublishJob(id, { status: 'queued', error: null, errorKey: null, canRetry: false });
  pump();
}

/** Clears a finished or failed job from the tray (and the device). */
export function dismissPublish(id: string): void {
  const job = getPublishJobs().find((item) => item.id === id);
  if (job && job.status !== 'succeeded' && job.status !== 'failed') return;
  entries.delete(id);
  removePublishJob(id);
  void deps.outbox.delete(id);
}

function fileFor(record: OutboxRecord, blob: Blob): File {
  if (record.kind === 'short') return new File([blob], 'short.mp4', { type: 'video/mp4' });
  if (record.story?.type === 'video') return new File([blob], 'story.mp4', { type: 'video/mp4' });
  return new File([blob], record.story?.filename || 'story.jpg', { type: blob.type || 'image/jpeg' });
}

/**
 * Picks up what a previous visit left in the outbox — for this account only. Other
 * accounts' records and anything older than a day are deleted unread.
 */
export async function restorePublishJobs(userId: string): Promise<void> {
  if (!userId || restoredFor === userId) return;
  restoredFor = userId;
  const records = await deps.outbox.list();
  for (const record of records) {
    if (entries.has(record.id) || getPublishJobs().some((job) => job.id === record.id)) continue;
    if (record.userId !== userId || deps.now() - record.createdAt > OUTBOX_MAX_AGE_MS
        || (record.kind === 'short' ? !record.short : !record.story)) {
      await deps.outbox.delete(record.id);
      continue;
    }
    const media = record.hasMedia ? await deps.outbox.getMedia(record.id) : null;
    if (!media) {
      // Stopped while the video was still being optimised: there is nothing to resume with.
      // Shown once, so the creator knows to publish it again.
      upsertPublishJob(jobFrom(record, { status: 'failed', errorKey: 'shortsPublishErrInterrupted', canRetry: false }));
      await deps.outbox.delete(record.id);
      continue;
    }
    const main = fileFor(record, media.main);
    entries.set(record.id, { record, prepare: null, main, poster: media.poster, controller: null, cancelled: false });
    const image = media.poster ?? (record.story && record.story.type !== 'video' ? main : null);
    const thumbnailUrl = image ? URL.createObjectURL(image) : null;
    upsertPublishJob(jobFrom(record, record.failure || record.failureKey
      ? { status: 'failed', error: record.failure, errorKey: record.failureKey, canRetry: true, thumbnailUrl }
      : { status: 'queued', progress: optimizeShare(record.kind), thumbnailUrl }));
  }
  pump();
}

// Sign-out: the old account's work stops here (store.resetPublishJobs).
onPublishReset(() => {
  entries.forEach((entry) => {
    entry.cancelled = true;
    entry.controller?.abort();
  });
  entries.clear();
  restoredFor = null;
});

/** Tests only: swap the network, the clock and storage for fakes. */
export function configurePublishQueueForTests(overrides: Partial<PublishDeps> | null): void {
  entries.forEach((entry) => entry.controller?.abort());
  entries.clear();
  activeId = null;
  restoredFor = null;
  deps = overrides ? { ...browserDeps, ...overrides } : browserDeps;
}
