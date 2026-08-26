/**
 * Shorts — resumable upload from the browser.
 *
 * Mobile connections drop. The whole point of this module is that a drop costs one part
 * (8 MB), not the whole video: parts are uploaded one at a time, each is retried with
 * backoff, and the server remembers which parts already landed. Re-running `startUpload`
 * with the same idempotency key resumes the same session rather than creating a second
 * short and a second R2 object.
 *
 * Nothing here is a security control. The browser's file.type, the extension and the
 * duration read from a <video> element are all conveniences to fail fast; the Worker
 * re-measures the real bytes after assembly and the database applies the limits again.
 */

import { supabase } from './supabase';
import { SHORTS_FORMAT, SHORTS_UPLOAD, planUploadParts } from './shortsConfig';

export interface UploadProgress {
  phase: 'preparing' | 'uploading' | 'finalizing' | 'done';
  /** 0..1 across the whole file. */
  progress: number;
  partsCompleted: number;
  partsTotal: number;
}

export interface StartUploadResult {
  shortId: string;
  uploadId: string;
  media: { duration_seconds: number; width: number; height: number; frame_rate: number | null };
}

export class ShortUploadError extends Error {
  constructor(message: string, readonly code?: string, readonly retryable = false) {
    super(message);
    this.name = 'ShortUploadError';
  }
}

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new ShortUploadError('Precisas de iniciar sessão para publicar.');
  return { Authorization: `Bearer ${token}` };
}

async function readError(res: Response, fallback: string): Promise<ShortUploadError> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  // 5xx and 429 are worth another attempt; a 4xx means the request itself is wrong.
  const retryable = res.status >= 500 || res.status === 429;
  return new ShortUploadError(body.error || fallback, body.code, retryable);
}

/**
 * Local pre-flight. Reads the file's real duration and dimensions through a <video>
 * element so an obviously invalid clip is rejected before any bytes leave the device.
 */
export async function inspectVideoFile(file: File): Promise<{
  durationSeconds: number;
  width: number;
  height: number;
}> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      const timeout = window.setTimeout(() => {
        reject(new ShortUploadError('Não foi possível ler este vídeo.'));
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
        reject(new ShortUploadError('Não foi possível ler este vídeo.'));
      };
      video.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Grabs a poster frame as WebP. Returns null rather than throwing: a missing poster is a
 * cosmetic downgrade (the feed falls back to the first video frame), never a reason to
 * fail a publish the user already waited through an upload for.
 */
export async function capturePosterFrame(file: File, maxWidth = 720): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<Blob | null>((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      video.muted = true;
      video.playsInline = true;
      const done = (value: Blob | null) => {
        window.clearTimeout(timeout);
        resolve(value);
      };
      const timeout = window.setTimeout(() => done(null), 20000);

      video.onloadedmetadata = () => {
        // Frame zero is very often black; step slightly in unless the clip is tiny.
        video.currentTime = Math.min(
          SHORTS_UPLOAD.posterCaptureAtSeconds,
          Math.max(0, (video.duration || 1) / 2)
        );
      };
      video.onseeked = () => {
        try {
          const scale = Math.min(1, maxWidth / (video.videoWidth || maxWidth));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round((video.videoWidth || maxWidth) * scale));
          canvas.height = Math.max(1, Math.round((video.videoHeight || maxWidth) * scale));
          const context = canvas.getContext('2d');
          if (!context) return done(null);
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(
            (blob) => done(blob && blob.size <= SHORTS_UPLOAD.maxPosterBytes ? blob : null),
            'image/webp',
            SHORTS_UPLOAD.posterQuality
          );
        } catch {
          done(null);
        }
      };
      video.onerror = () => done(null);
      video.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs the whole upload. `signal` cancels it; the caller is expected to follow a cancel
 * with `abortUpload()` so the server-side session and the R2 multipart upload are torn
 * down instead of sitting there holding storage until they expire.
 */
export async function startUpload(options: {
  file: File;
  businessPageId: string;
  idempotencyKey: string;
  onProgress?: (progress: UploadProgress) => void;
  signal?: AbortSignal;
}): Promise<StartUploadResult> {
  const { file, businessPageId, idempotencyKey, onProgress, signal } = options;

  if (!SHORTS_FORMAT.acceptedMimeTypes.includes(file.type as 'video/mp4' | 'video/quicktime')) {
    throw new ShortUploadError('Formato não suportado. Envia um vídeo MP4 (H.264).');
  }
  if (file.size > SHORTS_FORMAT.maxSourceBytes) {
    throw new ShortUploadError('O vídeo excede o tamanho máximo permitido (100 MB).');
  }

  onProgress?.({ phase: 'preparing', progress: 0, partsCompleted: 0, partsTotal: 0 });

  const headers = await authHeader();
  const initRes = await fetch('/api/shorts/upload/init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({
      business_page_id: businessPageId,
      size_bytes: file.size,
      idempotency_key: idempotencyKey,
    }),
    signal,
  });
  if (!initRes.ok) throw await readError(initRes, 'Não foi possível iniciar o envio.');

  const session = (await initRes.json()) as {
    upload_id: string;
    short_id: string;
    part_size_bytes: number;
    parts_total: number;
    parts: Array<{ partNumber: number }>;
  };

  const partSize = session.part_size_bytes || SHORTS_UPLOAD.partBytes;
  const plan = planUploadParts(file.size, partSize);
  // Resuming: whatever the server already holds is not sent again.
  const alreadyDone = new Set((session.parts ?? []).map((p) => p.partNumber));
  let completed = alreadyDone.size;

  onProgress?.({
    phase: 'uploading',
    progress: plan.length ? completed / plan.length : 0,
    partsCompleted: completed,
    partsTotal: plan.length,
  });

  for (const part of plan) {
    if (signal?.aborted) throw new ShortUploadError('Envio cancelado.');
    if (alreadyDone.has(part.partNumber)) continue;

    let lastError: ShortUploadError | null = null;
    for (let attempt = 1; attempt <= SHORTS_UPLOAD.maxPartAttempts; attempt++) {
      try {
        const res = await fetch(
          `/api/shorts/upload/part?upload_id=${encodeURIComponent(session.upload_id)}&part=${part.partNumber}`,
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
        lastError = await readError(res, 'Falha ao enviar parte do vídeo.');
        if (!lastError.retryable) throw lastError;
      } catch (error) {
        if (signal?.aborted) throw new ShortUploadError('Envio cancelado.');
        if (error instanceof ShortUploadError && !error.retryable) throw error;
        lastError = error instanceof ShortUploadError
          ? error
          : new ShortUploadError('Falha de rede ao enviar o vídeo.', undefined, true);
      }
      if (attempt < SHORTS_UPLOAD.maxPartAttempts) {
        // Exponential backoff: a flaky connection is usually fine a moment later, and
        // hammering it immediately just burns the user's data.
        await sleep(SHORTS_UPLOAD.retryBaseDelayMs * 2 ** (attempt - 1));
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

  const completeRes = await fetch('/api/shorts/upload/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ upload_id: session.upload_id }),
    signal,
  });
  if (!completeRes.ok) throw await readError(completeRes, 'Não foi possível finalizar o envio.');
  const finished = (await completeRes.json()) as {
    short_id?: string;
    media: StartUploadResult['media'];
  };

  onProgress?.({ phase: 'done', progress: 1, partsCompleted: completed, partsTotal: plan.length });

  return {
    shortId: finished.short_id ?? session.short_id,
    uploadId: session.upload_id,
    media: finished.media,
  };
}

/** Uploads the poster frame. Best-effort — a failure never blocks publishing. */
export async function uploadPoster(shortId: string, poster: Blob): Promise<boolean> {
  try {
    const headers = await authHeader();
    const res = await fetch(`/api/shorts/poster?short_id=${encodeURIComponent(shortId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/webp', ...headers },
      body: poster,
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** Tears down a cancelled or failed session so R2 does not keep the partial object. */
export async function abortUpload(uploadId: string): Promise<void> {
  try {
    const headers = await authHeader();
    await fetch('/api/shorts/upload/abort', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ upload_id: uploadId }),
    });
  } catch {
    // The server expires abandoned sessions on its own; a failed abort is not worth
    // surfacing to someone who already decided to cancel.
  }
}
