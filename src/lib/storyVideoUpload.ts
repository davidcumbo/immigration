/**
 * Video stories — the browser side.
 *
 * The Shorts adapter's twin: same resumable driver (`resumableUpload.ts`), pointed at
 * `/api/stories/*` with a story's own limits and wording. What differs from Shorts is not
 * the mechanics but the shape of the thing being published:
 *
 *  - 30 seconds and 30 MB, not 15 minutes and 100 MB.
 *  - No business page. Any signed-in user can post one.
 *  - The poster is REQUIRED, not best-effort. `turismo_posts.media_url` is NOT NULL and the
 *    poster is what fills it, which is exactly what lets the coverflow strip, the feed card
 *    and the map pin render a video story with no idea that it is one. A story with no
 *    thumbnail would be a hole in the strip, so a failed capture fails the publish.
 *  - Publishing is a separate call. `complete` validates and promotes the video but leaves
 *    the row in 'draft'; `publishStoryVideo` is the single moment it becomes visible, and
 *    the Worker refuses it unless both objects are actually in R2.
 */

import { supabase } from './supabase';
import { ShortCompressionCancelled, prepareVideoForDelivery } from './shortsCompression';
import {
  MediaUploadError,
  abortResumableUpload,
  capturePosterFrame,
  inspectVideoFile as inspectVideoFileShared,
  runResumableUpload,
  uploadPosterFrame,
  type ResumableUploadPipeline,
  type UploadProgress,
} from './resumableUpload';

export type { UploadProgress };
export { MediaUploadError as StoryUploadError };

export const STORY_VIDEO_FORMAT = Object.freeze({
  /** Stories are read on a phone-shaped screen, so they are framed 9:16 like the photos. */
  preferredAspectRatio: 9 / 16,
  maxDurationSeconds: 30,
  maxSourceBytes: 30 * 1024 * 1024,
  /**
   * What may be PICKED, as opposed to uploaded. The clip is compressed on the device before
   * it is sent, so the 30 MB ceiling applies to the result — applying it to the camera
   * original is what used to turn away an ordinary 30-second phone video (≈55 MB at 1080p)
   * before it had the chance to become the ≈8 MB it uploads as.
   */
  maxPickBytes: 300 * 1024 * 1024,
  /**
   * Only containers the Worker can actually parse. WebM is excluded on purpose — the server
   * would have to accept a file whose duration it cannot verify, which is the one thing
   * this whole pipeline exists to prevent.
   */
  acceptedMimeTypes: ['video/mp4', 'video/quicktime'] as const,
  acceptAttribute: 'video/mp4,video/quicktime',
  /** Combined picker: a story can be either, so the input offers both. */
  acceptAttributeWithImages: 'image/*,video/mp4,video/quicktime',
});

const STORY_UPLOAD_TUNING = Object.freeze({
  partBytes: 8 * 1024 * 1024,
  maxPartAttempts: 4,
  retryBaseDelayMs: 700,
  maxPosterBytes: 1024 * 1024,
  posterQuality: 0.72,
  posterCaptureAtSeconds: 0.6,
});

const STORY_PIPELINE: ResumableUploadPipeline = {
  basePath: '/api/stories',
  idField: 'story_id',
  maxSourceBytes: STORY_VIDEO_FORMAT.maxSourceBytes,
  acceptedMimeTypes: STORY_VIDEO_FORMAT.acceptedMimeTypes,
  partBytes: STORY_UPLOAD_TUNING.partBytes,
  maxPartAttempts: STORY_UPLOAD_TUNING.maxPartAttempts,
  retryBaseDelayMs: STORY_UPLOAD_TUNING.retryBaseDelayMs,
  messages: {
    needSession: 'Precisas de iniciar sessão para publicar um story.',
    badFormat: 'Formato não suportado. Envia um vídeo MP4.',
    tooLarge: 'O vídeo excede o tamanho máximo permitido (30 MB).',
    initFailed: 'Não foi possível iniciar o envio.',
    partFailed: 'Falha ao enviar parte do vídeo.',
    networkFailed: 'Falha de rede ao enviar o vídeo.',
    completeFailed: 'Não foi possível finalizar o envio.',
    cancelled: 'Envio cancelado.',
    unreadableVideo: 'Não foi possível ler este vídeo.',
  },
};

export function isVideoFile(file: File): boolean {
  return (STORY_VIDEO_FORMAT.acceptedMimeTypes as readonly string[]).includes(file.type)
    || file.type.startsWith('video/');
}

export function inspectStoryVideo(file: File) {
  return inspectVideoFileShared(file, STORY_PIPELINE.messages.unreadableVideo);
}

/**
 * Publishes a video story end to end: upload -> poster -> publish.
 *
 * Ordered so the story only ever becomes visible once everything it needs exists. A failure
 * anywhere before `publish` leaves a draft row nobody can see, which ages out on its own
 * 48h expiry and whose R2 objects are collected by the `stories/` lifecycle rule.
 */
export async function publishStoryVideo(options: {
  file: File;
  description: string;
  latitude?: number | null;
  longitude?: number | null;
  idempotencyKey: string;
  onProgress?: (progress: UploadProgress) => void;
  signal?: AbortSignal;
}): Promise<{ storyId: string }> {
  const { description, latitude, longitude, idempotencyKey, onProgress, signal } = options;

  // Local pre-flight, so an over-long clip costs nothing. The Worker re-measures the real
  // bytes and the database checks again — this is only here to save the user's data.
  const inspected = await inspectStoryVideo(options.file);
  if (inspected.durationSeconds > STORY_VIDEO_FORMAT.maxDurationSeconds + 0.5) {
    throw new MediaUploadError(
      `O vídeo é demasiado longo. Um story pode ter até ${STORY_VIDEO_FORMAT.maxDurationSeconds} segundos.`
    );
  }

  // Compressed on the device before a byte is sent: 720p, a bitrate mobile data can pull in
  // real time, index first. It is what makes the upload small and the story start instantly
  // for whoever opens it. The Worker measures what arrives and refuses anything outside the
  // delivery profile, so this is never what keeps a heavy file out.
  onProgress?.({ phase: 'preparing', progress: 0, partsCompleted: 0, partsTotal: 0 });
  let file: File;
  try {
    const prepared = await prepareVideoForDelivery(options.file, {
      signal,
      onProgress: (fraction) => onProgress?.({
        phase: 'preparing', progress: fraction, partsCompleted: 0, partsTotal: 0,
      }),
    });
    file = prepared.file;
  } catch (error) {
    if (error instanceof ShortCompressionCancelled) throw new MediaUploadError(STORY_PIPELINE.messages.cancelled);
    throw error;
  }
  if (file.size > STORY_VIDEO_FORMAT.maxSourceBytes) {
    throw new MediaUploadError(STORY_PIPELINE.messages.tooLarge);
  }

  // Captured BEFORE the upload: if this device cannot produce a poster there is no point
  // spending the user's data on an upload that could not be published anyway.
  const poster = await capturePosterFrame(file, {
    captureAtSeconds: STORY_UPLOAD_TUNING.posterCaptureAtSeconds,
    quality: STORY_UPLOAD_TUNING.posterQuality,
    maxBytes: STORY_UPLOAD_TUNING.maxPosterBytes,
  });
  if (!poster) {
    throw new MediaUploadError('Não foi possível preparar a pré-visualização deste vídeo.');
  }

  const uploaded = await runResumableUpload({
    pipeline: STORY_PIPELINE,
    file,
    idempotencyKey,
    onProgress,
    signal,
  });

  const posterUpload = await uploadPosterFrame(STORY_PIPELINE, 'story_id', uploaded.resourceId, poster);
  if (!posterUpload.ok) {
    // The server's own reason, when it gave one. This step is where publishing actually
    // failed in production and the generic message told nobody anything.
    throw new MediaUploadError(
      posterUpload.error || 'Não foi possível enviar a pré-visualização do vídeo.'
    );
  }

  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new MediaUploadError(STORY_PIPELINE.messages.needSession);

  const res = await fetch('/api/stories/publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      story_id: uploaded.resourceId,
      description,
      latitude: latitude ?? null,
      longitude: longitude ?? null,
    }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    throw new MediaUploadError(body.error || 'Não foi possível publicar o story.', body.code);
  }

  return { storyId: uploaded.resourceId };
}

export function abortStoryUpload(uploadId: string): Promise<void> {
  return abortResumableUpload(STORY_PIPELINE, uploadId);
}

// --- Playback -------------------------------------------------------------------------

export interface StoryPlaybackToken {
  exp: number;
  sig: string;
}

/**
 * Mints playback tokens for a batch of video stories — one request per strip, not one per
 * story. An id that is expired, still a draft, or was just deleted simply comes back
 * without a token, which is what makes a deleted story stop playing immediately even though
 * its bytes linger in R2 until the lifecycle rule collects them.
 */
export async function fetchStoryPlaybackTokens(
  storyIds: string[]
): Promise<Record<string, StoryPlaybackToken>> {
  if (storyIds.length === 0) return {};
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return {};

  const res = await fetch('/api/stories/playback-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ story_ids: storyIds }),
  });
  if (!res.ok) return {};
  const body = (await res.json()) as { tokens?: Record<string, StoryPlaybackToken> };
  return body.tokens ?? {};
}

/** Builds the playable URL for a story video. Returns null without a token. */
export function storyVideoUrl(storyId: string, token: StoryPlaybackToken | undefined): string | null {
  if (!token) return null;
  return `/story-media/${storyId}/video.mp4?exp=${token.exp}&sig=${token.sig}`;
}
