/**
 * Video stories — the browser side.
 *
 * The Shorts adapter's twin: same resumable driver (`resumableUpload.ts`), pointed at
 * `/api/stories/*` with a story's own limits and wording. What differs from Shorts is not
 * the mechanics but the shape of the thing being published:
 *
 *  - Its own limits (STORY_VIDEO_FORMAT): megabytes are what count, minutes follow.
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
import { mediaSrc, platformUrl } from './platform';

export type { UploadProgress };
export { MediaUploadError as StoryUploadError };

export const STORY_VIDEO_FORMAT = Object.freeze({
  /** Stories are read on a phone-shaped screen, so they are framed 9:16 like the photos. */
  preferredAspectRatio: 9 / 16,
  /**
   * THE SIZE IS THE LIMIT THAT MATTERS. A story may run up to thirty minutes, but what the
   * platform stores and what a viewer on mobile data has to pull is megabytes — so the clip
   * is compressed on the device to fit `maxSourceBytes`, giving up resolution as it gets
   * longer (720p for a few minutes, 360p near the half-hour). Only a video too long to fit
   * at any acceptable quality is turned away.
   */
  maxDurationSeconds: 30 * 60,
  maxSourceBytes: 50 * 1024 * 1024,
  /**
   * What may be PICKED, as opposed to uploaded: the camera original, before compression.
   * Half an hour of 1080p phone video is a couple of gigabytes as shot.
   */
  maxPickBytes: 3 * 1024 * 1024 * 1024,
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
    tooLarge: `O vídeo excede o tamanho máximo permitido (${Math.round(STORY_VIDEO_FORMAT.maxSourceBytes / 1024 / 1024)} MB).`,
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

/** A video story ready to upload: compressed, measured, and with its poster frame. */
export interface PreparedStoryVideo {
  file: File;
  poster: Blob;
  sourceBytes: number;
  outputBytes: number;
  /** Why the device could not re-encode it, when it could not (technical, for diagnosis). */
  notCompressed?: string;
}

const megabytes = (bytes: number) => Math.max(1, Math.round(bytes / 1024 / 1024));

/**
 * Everything that happens to a picked video BEFORE it is uploaded, in one step the composer
 * runs the moment a file is chosen — so the creator watches it happen in the editor instead
 * of pressing "publish" and wondering whether anything is going on.
 *
 * In order: the duration check (cheap, and fails in a second); compression to the size
 * budget (the slow part, with real progress); the size check on the RESULT; the poster.
 * Every refusal here is a specific sentence, because each one is something the creator can
 * act on — shorten it, or try another device.
 *
 * None of this is a security control. The Worker measures the uploaded bytes again.
 */
export async function prepareStoryVideo(
  source: File,
  options: { onProgress?: (fraction: number) => void; signal?: AbortSignal } = {},
): Promise<PreparedStoryVideo> {
  const { onProgress, signal } = options;
  const limitMb = megabytes(STORY_VIDEO_FORMAT.maxSourceBytes);

  const inspected = await inspectStoryVideo(source);
  if (inspected.durationSeconds > STORY_VIDEO_FORMAT.maxDurationSeconds + 0.5) {
    throw new MediaUploadError(
      `O vídeo é demasiado longo. Um story pode ter até ${Math.round(STORY_VIDEO_FORMAT.maxDurationSeconds / 60)} minutos.`
    );
  }

  let prepared;
  try {
    prepared = await prepareVideoForDelivery(source, {
      signal, onProgress, maxBytes: STORY_VIDEO_FORMAT.maxSourceBytes,
    });
  } catch (error) {
    if (error instanceof ShortCompressionCancelled) throw new MediaUploadError(STORY_PIPELINE.messages.cancelled);
    throw error;
  }

  if (prepared.exceedsBudget) {
    throw new MediaUploadError(
      `Este vídeo é demasiado longo para caber em ${limitMb} MB com qualidade aceitável. Envia um vídeo mais curto.`
    );
  }
  if (prepared.file.size > STORY_VIDEO_FORMAT.maxSourceBytes) {
    // Say WHY it is still too big. "Exceeds 30 MB" about a 20-second clip told the creator
    // nothing, when the real story was that this device had not been able to compress it.
    throw new MediaUploadError(
      prepared.notCompressed
        ? `Este dispositivo não conseguiu comprimir o vídeo (${megabytes(prepared.file.size)} MB; o máximo é ${limitMb} MB). Atualiza o navegador ou envia um vídeo mais curto. [${prepared.notCompressed}]`
        : STORY_PIPELINE.messages.tooLarge
    );
  }

  // From the compressed file first (it is what will be played); the original is the
  // fallback, since some decoders paint a frame from one and not the other.
  const posterOptions = {
    captureAtSeconds: STORY_UPLOAD_TUNING.posterCaptureAtSeconds,
    quality: STORY_UPLOAD_TUNING.posterQuality,
    maxBytes: STORY_UPLOAD_TUNING.maxPosterBytes,
  };
  const poster = (await capturePosterFrame(prepared.file, posterOptions))
    ?? (await capturePosterFrame(source, posterOptions));
  if (!poster) {
    throw new MediaUploadError('Não foi possível preparar a pré-visualização deste vídeo.');
  }

  return {
    file: prepared.file,
    poster,
    sourceBytes: prepared.sourceBytes,
    outputBytes: prepared.outputBytes,
    notCompressed: prepared.notCompressed,
  };
}

/**
 * Publishes a video story end to end: (prepare ->) upload -> poster -> publish.
 *
 * Ordered so the story only ever becomes visible once everything it needs exists. A failure
 * anywhere before `publish` leaves a draft row nobody can see, which ages out on its own
 * 48h expiry and whose R2 objects are collected by the `stories/` lifecycle rule.
 *
 * The composer hands over a video it has ALREADY prepared, so pressing publish goes straight
 * to uploading. Passing a raw `file` instead still works and prepares it first.
 */
export async function publishStoryVideo(options: {
  file?: File;
  prepared?: PreparedStoryVideo;
  description: string;
  latitude?: number | null;
  longitude?: number | null;
  idempotencyKey: string;
  onProgress?: (progress: UploadProgress) => void;
  signal?: AbortSignal;
}): Promise<{ storyId: string }> {
  const { description, latitude, longitude, idempotencyKey, onProgress, signal } = options;

  let prepared = options.prepared;
  if (!prepared) {
    if (!options.file) throw new MediaUploadError(STORY_PIPELINE.messages.unreadableVideo);
    onProgress?.({ phase: 'preparing', progress: 0, partsCompleted: 0, partsTotal: 0 });
    prepared = await prepareStoryVideo(options.file, {
      signal,
      onProgress: (fraction) => onProgress?.({
        phase: 'preparing', progress: fraction, partsCompleted: 0, partsTotal: 0,
      }),
    });
  }

  const uploaded = await uploadStoryVideo({ file: prepared.file, idempotencyKey, onProgress, signal });
  await uploadStoryPoster(uploaded.storyId, prepared.poster);
  await publishUploadedStoryVideo({ storyId: uploaded.storyId, description, latitude, longitude });
  return { storyId: uploaded.storyId };
}

/*
 * The three steps of publishing a video story, separately — so the background publisher
 * (lib/publishQueue) can repeat any one of them after a dropped connection without redoing
 * the others. Each is safe to repeat: the upload resumes its session by idempotency key, the
 * poster is overwritten in place, and the publish call updates the same row to the same state.
 */

/** Sends the (already optimised) video in resumable parts. */
export async function uploadStoryVideo(options: {
  file: File;
  idempotencyKey: string;
  onProgress?: (progress: UploadProgress) => void;
  /** Told as soon as the server has opened (or resumed) the session. */
  onSession?: (session: { uploadId: string; storyId: string; resumed: boolean }) => void;
  signal?: AbortSignal;
}): Promise<{ storyId: string; uploadId: string }> {
  const uploaded = await runResumableUpload({
    pipeline: STORY_PIPELINE,
    file: options.file,
    idempotencyKey: options.idempotencyKey,
    onProgress: options.onProgress,
    onSession: options.onSession
      ? ({ uploadId, resourceId, resumed }) => options.onSession?.({ uploadId, storyId: resourceId, resumed })
      : undefined,
    signal: options.signal,
  });
  return { storyId: uploaded.resourceId, uploadId: uploaded.uploadId };
}

/** Sends the poster. Required: it is what every thumbnail of the story shows. */
export async function uploadStoryPoster(storyId: string, poster: Blob): Promise<void> {
  const posterUpload = await uploadPosterFrame(STORY_PIPELINE, 'story_id', storyId, poster);
  if (!posterUpload.ok) {
    // The server's own reason, when it gave one. This step is where publishing actually
    // failed in production and the generic message told nobody anything. No reason at all
    // means no answer arrived — the network — which is worth trying again.
    throw new MediaUploadError(
      posterUpload.error || 'Não foi possível enviar a pré-visualização do vídeo.',
      undefined,
      !posterUpload.error,
    );
  }
}

/** Makes the uploaded story visible. The Worker refuses it unless both objects are in R2. */
export async function publishUploadedStoryVideo(options: {
  storyId: string;
  description: string;
  latitude?: number | null;
  longitude?: number | null;
}): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new MediaUploadError(STORY_PIPELINE.messages.needSession);

  const res = await fetch(platformUrl('/api/stories/publish'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      story_id: options.storyId,
      description: options.description,
      latitude: options.latitude ?? null,
      longitude: options.longitude ?? null,
    }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
    throw new MediaUploadError(
      body.error || 'Não foi possível publicar o story.', body.code, res.status >= 500, res.status,
    );
  }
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

  const res = await fetch(platformUrl('/api/stories/playback-token'), {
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
  return mediaSrc(`/story-media/${storyId}/video.mp4?exp=${token.exp}&sig=${token.sig}`);
}
