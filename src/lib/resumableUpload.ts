/**
 * Resumable video upload from the browser — the shared driver.
 *
 * This was `shortsUpload.ts`, lifted out unchanged when video stories needed the same
 * thing. Both features hand the Worker a video in parts, resume where a dropped mobile
 * connection left off, and have the server re-measure the real bytes afterwards; the ONLY
 * differences are the endpoint prefix, what the init call has to say about ownership, and
 * the limits. Those are the `ResumableUploadPipeline` below — everything else is one
 * implementation, so a fix to the retry/resume logic fixes it for both.
 *
 * Mobile connections drop. The whole point is that a drop costs one part, not the whole
 * video: parts go up one at a time, each is retried with backoff, and the server remembers
 * which parts already landed. Re-running with the same idempotency key resumes the same
 * session rather than creating a second row and a second R2 object.
 *
 * Nothing here is a security control. The browser's file.type, the extension and the
 * duration read from a <video> element are all conveniences to fail fast; the Worker
 * re-measures the assembled object and the database applies the limits again.
 */

import { supabase } from './supabase';

export interface UploadProgress {
  phase: 'preparing' | 'uploading' | 'finalizing' | 'done';
  /** 0..1 across the whole file. */
  progress: number;
  partsCompleted: number;
  partsTotal: number;
}

export interface UploadedMedia {
  duration_seconds: number;
  width: number;
  height: number;
  frame_rate?: number | null;
}

export class MediaUploadError extends Error {
  constructor(message: string, readonly code?: string, readonly retryable = false) {
    super(message);
    this.name = 'MediaUploadError';
  }
}

/** Everything that differs between the Shorts pipeline and the story-video pipeline. */
export interface ResumableUploadPipeline {
  /** Endpoint prefix, e.g. '/api/shorts' or '/api/stories'. */
  basePath: string;
  /** Name of the resource id field in the init/complete responses ('short_id' | 'story_id'). */
  idField: string;
  maxSourceBytes: number;
  acceptedMimeTypes: readonly string[];
  partBytes: number;
  maxPartAttempts: number;
  retryBaseDelayMs: number;
  messages: {
    needSession: string;
    badFormat: string;
    tooLarge: string;
    initFailed: string;
    partFailed: string;
    networkFailed: string;
    completeFailed: string;
    cancelled: string;
    unreadableVideo: string;
  };
}

async function authHeader(pipeline: ResumableUploadPipeline): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new MediaUploadError(pipeline.messages.needSession);
  return { Authorization: `Bearer ${token}` };
}

async function readError(res: Response, fallback: string): Promise<MediaUploadError> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  // 5xx and 429 are worth another attempt; a 4xx means the request itself is wrong.
  const retryable = res.status >= 500 || res.status === 429;
  return new MediaUploadError(body.error || fallback, body.code, retryable);
}

/**
 * Splits a source file into part boundaries. Exported so the upload logic and its tests
 * agree on exactly one definition of "which byte range is part N".
 */
export function planUploadParts(
  sizeBytes: number, partBytes: number
): Array<{ partNumber: number; start: number; end: number }> {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) return [];
  const parts: Array<{ partNumber: number; start: number; end: number }> = [];
  let start = 0;
  let partNumber = 1;
  while (start < sizeBytes) {
    const end = Math.min(start + partBytes, sizeBytes);
    parts.push({ partNumber, start, end });
    start = end;
    partNumber++;
  }
  return parts;
}

/**
 * Local pre-flight. Reads the file's real duration and dimensions through a <video> element
 * so an obviously invalid clip is rejected before any bytes leave the device.
 */
export function inspectVideoFile(
  file: File,
  unreadableMessage = 'Não foi possível ler este vídeo.'
): Promise<{ durationSeconds: number; width: number; height: number }> {
  const url = URL.createObjectURL(file);
  return new Promise<{ durationSeconds: number; width: number; height: number }>((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    const timeout = window.setTimeout(() => {
      reject(new MediaUploadError(unreadableMessage));
    }, 20000);
    video.onloadedmetadata = () => {
      window.clearTimeout(timeout);
      resolve({
        durationSeconds: Number.isFinite(video.duration) ? video.duration : 0,
        width: video.videoWidth,
        height: video.videoHeight,
      });
    };
    video.onerror = () => {
      window.clearTimeout(timeout);
      reject(new MediaUploadError(unreadableMessage));
    };
    video.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

/**
 * Encodes a video element's CURRENT frame as an image blob.
 *
 * WebP first, JPEG second — and the FORMAT IS VERIFIED, not assumed. Safari does not
 * implement `toBlob(..., 'image/webp')`: it ignores the request and silently returns a PNG.
 * That is bad twice over. The server used to reject the unexpected format outright (which
 * made video stories impossible to publish and left every iPhone-posted Short with no
 * thumbnail), and a PNG of a 720px frame routinely blows past `maxBytes`, so even an
 * accepting server would have got nothing. Asking for JPEG explicitly gets a format Safari
 * really does encode, at a size that fits.
 *
 * Exported because a poster is not only captured at upload time: an already-published Short
 * whose poster never landed is repaired by pointing this at the <video> already on screen.
 * The media route is same-origin, so the canvas is not tainted and this works on a playing
 * Short exactly as it does on a local file.
 */
export async function encodePosterFrame(
  video: HTMLVideoElement,
  options: { maxWidth?: number; quality?: number; maxBytes?: number } = {}
): Promise<Blob | null> {
  const { maxWidth = 720, quality = 0.72, maxBytes = 1024 * 1024 } = options;

  const encode = (canvas: HTMLCanvasElement, type: string): Promise<Blob | null> =>
    new Promise((resolveBlob) => {
      try {
        canvas.toBlob((blob) => resolveBlob(blob), type, quality);
      } catch {
        resolveBlob(null);
      }
    });

  try {
    const scale = Math.min(1, maxWidth / (video.videoWidth || maxWidth));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((video.videoWidth || maxWidth) * scale));
    canvas.height = Math.max(1, Math.round((video.videoHeight || maxWidth) * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    const webp = await encode(canvas, 'image/webp');
    if (webp && webp.type === 'image/webp' && webp.size <= maxBytes) return webp;

    const jpeg = await encode(canvas, 'image/jpeg');
    if (jpeg && jpeg.size <= maxBytes) return jpeg;

    // Last chance: whatever the first attempt produced, if it at least fits. A large-ish
    // PNG poster beats no poster.
    return webp && webp.size <= maxBytes ? webp : null;
  } catch {
    return null;
  }
}

/**
 * Grabs a poster frame as WebP.
 *
 * Two seek attempts, not one: the first steps slightly into the clip because frame zero is
 * very often black, and if that seek or draw fails (some mobile decoders will not paint a
 * seeked frame on the first try) it falls back to frame zero rather than giving up. A
 * black-ish poster still beats none — for a story it IS the thumbnail the whole feed
 * renders, so `turismo_posts.media_url` depends on getting one.
 *
 * Returns null if both attempts fail; the caller decides whether that is fatal.
 */
export function capturePosterFrame(
  file: File,
  options: { maxWidth?: number; captureAtSeconds?: number; quality?: number; maxBytes?: number } = {}
): Promise<Blob | null> {
  const {
    maxWidth = 720,
    captureAtSeconds = 0.6,
    quality = 0.72,
    maxBytes = 1024 * 1024,
  } = options;

  const url = URL.createObjectURL(file);
  return new Promise<Blob | null>((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    let triedFallback = false;

    const done = (value: Blob | null) => {
      window.clearTimeout(timeout);
      resolve(value);
    };
    const timeout = window.setTimeout(() => done(null), 20000);

    const drawToBlob = () => encodePosterFrame(video, { maxWidth, quality, maxBytes });

    video.onloadedmetadata = () => {
      video.currentTime = Math.min(captureAtSeconds, Math.max(0, (video.duration || 1) / 2));
    };

    video.onseeked = () => {
      void drawToBlob().then((blob) => {
        if (blob) return done(blob);
        // Second and final attempt, at frame zero. Skipped when the first seek was already
        // at (or next to) zero: re-assigning the same currentTime does not fire `seeked`
        // again, so the fallback would just hang until the timeout.
        if (!triedFallback && video.currentTime > 0.05) {
          triedFallback = true;
          video.currentTime = 0;
          return;
        }
        done(null);
      });
    };

    video.onerror = () => done(null);
    video.src = url;
  }).finally(() => URL.revokeObjectURL(url));
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs the whole upload. `signal` cancels it; the caller is expected to follow a cancel with
 * `abortResumableUpload()` so the server-side session and the R2 multipart upload are torn
 * down instead of sitting there holding storage until they expire.
 */
export async function runResumableUpload(options: {
  pipeline: ResumableUploadPipeline;
  file: File;
  /** Extra fields the pipeline's init endpoint needs (Shorts sends business_page_id). */
  initFields?: Record<string, unknown>;
  idempotencyKey: string;
  onProgress?: (progress: UploadProgress) => void;
  signal?: AbortSignal;
}): Promise<{ resourceId: string; uploadId: string; media: UploadedMedia }> {
  const { pipeline, file, initFields = {}, idempotencyKey, onProgress, signal } = options;

  if (!pipeline.acceptedMimeTypes.includes(file.type)) {
    throw new MediaUploadError(pipeline.messages.badFormat);
  }
  if (file.size > pipeline.maxSourceBytes) {
    throw new MediaUploadError(pipeline.messages.tooLarge);
  }

  onProgress?.({ phase: 'preparing', progress: 0, partsCompleted: 0, partsTotal: 0 });

  const headers = await authHeader(pipeline);
  const initRes = await fetch(`${pipeline.basePath}/upload/init`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ ...initFields, size_bytes: file.size, idempotency_key: idempotencyKey }),
    signal,
  });
  if (!initRes.ok) throw await readError(initRes, pipeline.messages.initFailed);

  const session = (await initRes.json()) as Record<string, any>;
  const uploadId: string = session.upload_id;
  const resourceIdFromInit: string = session[pipeline.idField];

  const partSize = session.part_size_bytes || pipeline.partBytes;
  const plan = planUploadParts(file.size, partSize);
  // Resuming: whatever the server already holds is not sent again.
  const alreadyDone = new Set(
    ((session.parts ?? []) as Array<{ partNumber: number }>).map((p) => p.partNumber)
  );
  let completed = alreadyDone.size;

  onProgress?.({
    phase: 'uploading',
    progress: plan.length ? completed / plan.length : 0,
    partsCompleted: completed,
    partsTotal: plan.length,
  });

  for (const part of plan) {
    if (signal?.aborted) throw new MediaUploadError(pipeline.messages.cancelled);
    if (alreadyDone.has(part.partNumber)) continue;

    let lastError: MediaUploadError | null = null;
    for (let attempt = 1; attempt <= pipeline.maxPartAttempts; attempt++) {
      try {
        const res = await fetch(
          `${pipeline.basePath}/upload/part?upload_id=${encodeURIComponent(uploadId)}&part=${part.partNumber}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/octet-stream', ...headers },
            body: file.slice(part.start, part.end),
            signal,
          }
        );
        if (res.ok) {
          lastError = null;
          break;
        }
        lastError = await readError(res, pipeline.messages.partFailed);
        if (!lastError.retryable) throw lastError;
      } catch (error) {
        if (signal?.aborted) throw new MediaUploadError(pipeline.messages.cancelled);
        if (error instanceof MediaUploadError && !error.retryable) throw error;
        lastError = error instanceof MediaUploadError
          ? error
          : new MediaUploadError(pipeline.messages.networkFailed, undefined, true);
      }
      if (attempt < pipeline.maxPartAttempts) {
        // Exponential backoff: a flaky connection is usually fine a moment later, and
        // hammering it immediately just burns the user's data.
        await sleep(pipeline.retryBaseDelayMs * 2 ** (attempt - 1));
      }
    }
    if (lastError) throw lastError;

    completed++;
    onProgress?.({
      phase: 'uploading',
      progress: completed / plan.length,
      partsCompleted: completed,
      partsTotal: plan.length,
    });
  }

  onProgress?.({ phase: 'finalizing', progress: 1, partsCompleted: completed, partsTotal: plan.length });

  const completeRes = await fetch(`${pipeline.basePath}/upload/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ upload_id: uploadId }),
    signal,
  });
  if (!completeRes.ok) throw await readError(completeRes, pipeline.messages.completeFailed);
  const finished = (await completeRes.json()) as Record<string, any>;

  onProgress?.({ phase: 'done', progress: 1, partsCompleted: completed, partsTotal: plan.length });

  return {
    resourceId: finished[pipeline.idField] ?? resourceIdFromInit,
    uploadId,
    media: finished.media as UploadedMedia,
  };
}

/** Tears down a cancelled or failed session so R2 does not keep the partial object. */
export async function abortResumableUpload(
  pipeline: ResumableUploadPipeline, uploadId: string
): Promise<void> {
  try {
    const headers = await authHeader(pipeline);
    await fetch(`${pipeline.basePath}/upload/abort`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ upload_id: uploadId }),
    });
  } catch {
    // The server expires abandoned sessions on its own; a failed abort is not worth
    // surfacing to someone who already decided to cancel.
  }
}

/**
 * Uploads a captured poster frame. Best-effort for Shorts; required for stories.
 *
 * Returns the server's own reason on failure rather than a bare false: a story cannot be
 * published without a poster, so "why" is the difference between an actionable message and
 * the silent dead end this used to be.
 */
export async function uploadPosterFrame(
  pipeline: ResumableUploadPipeline, queryParam: string, resourceId: string, poster: Blob
): Promise<{ ok: boolean; error?: string }> {
  try {
    const headers = await authHeader(pipeline);
    const res = await fetch(
      `${pipeline.basePath}/poster?${queryParam}=${encodeURIComponent(resourceId)}`,
      {
        method: 'POST',
        // The blob's REAL type, not a hardcoded one — capturePosterFrame falls back to JPEG
        // where WebP is unavailable. The server sniffs the bytes regardless, so this header
        // is honesty rather than authority.
        headers: { 'Content-Type': poster.type || 'application/octet-stream', ...headers },
        body: poster,
      }
    );
    if (res.ok) return { ok: true };
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    return { ok: false, error: body.error };
  } catch {
    return { ok: false };
  }
}
