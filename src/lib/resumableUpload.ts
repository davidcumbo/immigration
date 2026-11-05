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
import { readVideoMetadata } from './videoFile';
import { platformUrl } from './platform';

// The poster helpers live in videoFile.ts (framework-free, shared with the Ads Manager).
export { capturePosterFrame, encodePosterFrame } from './videoFile';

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
  constructor(message: string, readonly code?: string, readonly retryable = false, readonly status?: number) {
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
  return new MediaUploadError(body.error || fallback, body.code, retryable, res.status);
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
export async function inspectVideoFile(
  file: File,
  unreadableMessage = 'Não foi possível ler este vídeo.'
): Promise<{ durationSeconds: number; width: number; height: number }> {
  const facts = await readVideoMetadata(file);
  if (!facts) throw new MediaUploadError(unreadableMessage);
  return facts;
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
  /** Told as soon as the server has opened (or resumed) the session. */
  onSession?: (session: { uploadId: string; resourceId: string; resumed: boolean }) => void;
  signal?: AbortSignal;
}): Promise<{ resourceId: string; uploadId: string; media: UploadedMedia }> {
  const { pipeline, file, initFields = {}, idempotencyKey, onProgress, onSession, signal } = options;

  if (!pipeline.acceptedMimeTypes.includes(file.type)) {
    throw new MediaUploadError(pipeline.messages.badFormat);
  }
  if (file.size > pipeline.maxSourceBytes) {
    throw new MediaUploadError(pipeline.messages.tooLarge);
  }

  onProgress?.({ phase: 'preparing', progress: 0, partsCompleted: 0, partsTotal: 0 });

  const headers = await authHeader(pipeline);
  const initRes = await fetch(platformUrl(`${pipeline.basePath}/upload/init`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ ...initFields, size_bytes: file.size, idempotency_key: idempotencyKey }),
    signal,
  });
  if (!initRes.ok) throw await readError(initRes, pipeline.messages.initFailed);

  const session = (await initRes.json()) as Record<string, any>;
  const uploadId: string = session.upload_id;
  const resourceIdFromInit: string = session[pipeline.idField];
  onSession?.({ uploadId, resourceId: resourceIdFromInit, resumed: session.resumed === true });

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
          platformUrl(`${pipeline.basePath}/upload/part?upload_id=${encodeURIComponent(uploadId)}&part=${part.partNumber}`),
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

  const completeRes = await fetch(platformUrl(`${pipeline.basePath}/upload/complete`), {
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
    await fetch(platformUrl(`${pipeline.basePath}/upload/abort`), {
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
      platformUrl(`${pipeline.basePath}/poster?${queryParam}=${encodeURIComponent(resourceId)}`),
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
