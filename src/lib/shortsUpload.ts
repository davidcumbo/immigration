/**
 * Shorts — resumable upload from the browser.
 *
 * The implementation moved to `resumableUpload.ts` when video stories needed the identical
 * machinery (parts, retries, resume-by-idempotency-key, poster capture). This file is the
 * Shorts *adapter*: it pins the endpoint prefix, the limits and the wording, and keeps the
 * public API byte-for-byte what ShortComposer already imports, so nothing at the call site
 * changed. See `storyVideoUpload.ts` for the other adapter.
 *
 * Nothing here is a security control. The browser's file.type, the extension and the
 * duration read from a <video> element are all conveniences to fail fast; the Worker
 * re-measures the real bytes after assembly and the database applies the limits again.
 */

import { SHORTS_FORMAT, SHORTS_UPLOAD } from './shortsConfig';
import {
  MediaUploadError,
  abortResumableUpload,
  capturePosterFrame as capturePosterFrameShared,
  inspectVideoFile as inspectVideoFileShared,
  runResumableUpload,
  uploadPosterFrame,
  type ResumableUploadPipeline,
  type UploadProgress,
} from './resumableUpload';

export type { UploadProgress };
// Re-exported under the name the Shorts code has always used. It is the same class, so
// existing `err instanceof ShortUploadError` checks keep working unchanged.
export { MediaUploadError as ShortUploadError };

export interface StartUploadResult {
  shortId: string;
  uploadId: string;
  media: { duration_seconds: number; width: number; height: number; frame_rate: number | null };
}

const SHORTS_PIPELINE: ResumableUploadPipeline = {
  basePath: '/api/shorts',
  idField: 'short_id',
  maxSourceBytes: SHORTS_FORMAT.maxSourceBytes,
  acceptedMimeTypes: SHORTS_FORMAT.acceptedMimeTypes,
  partBytes: SHORTS_UPLOAD.partBytes,
  maxPartAttempts: SHORTS_UPLOAD.maxPartAttempts,
  retryBaseDelayMs: SHORTS_UPLOAD.retryBaseDelayMs,
  messages: {
    needSession: 'Precisas de iniciar sessão para publicar.',
    badFormat: 'Formato não suportado. Envia um vídeo MP4 (H.264).',
    tooLarge: 'O vídeo excede o tamanho máximo permitido (100 MB).',
    initFailed: 'Não foi possível iniciar o envio.',
    partFailed: 'Falha ao enviar parte do vídeo.',
    networkFailed: 'Falha de rede ao enviar o vídeo.',
    completeFailed: 'Não foi possível finalizar o envio.',
    cancelled: 'Envio cancelado.',
    unreadableVideo: 'Não foi possível ler este vídeo.',
  },
};

export function inspectVideoFile(file: File) {
  return inspectVideoFileShared(file, SHORTS_PIPELINE.messages.unreadableVideo);
}

/**
 * Grabs a poster frame as WebP. Returns null rather than throwing: for a Short a missing
 * poster is a cosmetic downgrade (the feed falls back to the first video frame), never a
 * reason to fail a publish the user already waited through an upload for.
 */
export function capturePosterFrame(file: File, maxWidth = 720): Promise<Blob | null> {
  return capturePosterFrameShared(file, {
    maxWidth,
    captureAtSeconds: SHORTS_UPLOAD.posterCaptureAtSeconds,
    quality: SHORTS_UPLOAD.posterQuality,
    maxBytes: SHORTS_UPLOAD.maxPosterBytes,
  });
}

export async function startUpload(options: {
  file: File;
  businessPageId: string;
  idempotencyKey: string;
  onProgress?: (progress: UploadProgress) => void;
  /** Told as soon as the server has opened (or resumed) the session. */
  onSession?: (session: { uploadId: string; shortId: string; resumed: boolean }) => void;
  signal?: AbortSignal;
}): Promise<StartUploadResult> {
  const result = await runResumableUpload({
    pipeline: SHORTS_PIPELINE,
    file: options.file,
    initFields: { business_page_id: options.businessPageId },
    idempotencyKey: options.idempotencyKey,
    onProgress: options.onProgress,
    onSession: options.onSession
      ? ({ uploadId, resourceId, resumed }) => options.onSession?.({ uploadId, shortId: resourceId, resumed })
      : undefined,
    signal: options.signal,
  });
  return {
    shortId: result.resourceId,
    uploadId: result.uploadId,
    media: {
      duration_seconds: result.media.duration_seconds,
      width: result.media.width,
      height: result.media.height,
      frame_rate: result.media.frame_rate ?? null,
    },
  };
}

/** Uploads the poster frame. Best-effort — a failure never blocks publishing. */
export async function uploadPoster(shortId: string, poster: Blob): Promise<boolean> {
  const { ok } = await uploadPosterFrame(SHORTS_PIPELINE, 'short_id', shortId, poster);
  return ok;
}

/** Tears down a cancelled or failed session so R2 does not keep the partial object. */
export function abortUpload(uploadId: string): Promise<void> {
  return abortResumableUpload(SHORTS_PIPELINE, uploadId);
}
