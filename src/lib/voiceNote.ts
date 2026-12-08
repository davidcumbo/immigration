/**
 * Shared voice-note path — the same caps and upload the group chat already uses.
 *
 * Owner: audio posts and audio comments must reuse this path (duration, size, MIME,
 * Worker upload to `audios`, security). Do not invent a second recorder or ceiling.
 *
 * Caps live here so ChatGroupPage, CommentSection and CreatePostModal cannot drift.
 */
import { uploadToR2, type UploadResult } from './storage';

/** Two minutes — group chat auto-stop (ChatGroupPage historically). */
export const VOICE_NOTE_MAX_SECONDS = 120;
/** ~32 kbps keeps a two-minute note under the Worker 2 MB audio cap. */
export const VOICE_NOTE_BITS_PER_SECOND = 32_000;
/** Same as Worker `AUDIO_UPLOAD_MAX_BYTES`. */
export const VOICE_NOTE_MAX_BYTES = 2 * 1024 * 1024;

export const VOICE_NOTE_CONTAINERS = [
  'audio/mp4',
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/ogg',
] as const;

export const VOICE_NOTE_EXTENSIONS: Record<string, string> = {
  'audio/mp4': 'm4a',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
};

/** Prefer the first MediaRecorder container the browser actually supports. */
export function pickVoiceNoteMimeType(): string | undefined {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return undefined;
  }
  return VOICE_NOTE_CONTAINERS.find((type) => MediaRecorder.isTypeSupported(type));
}

/** Bare media type of a recording: what the recorder reports, without codec parameters. */
export function voiceNoteType(recorder: MediaRecorder, requested: string | undefined): string {
  const reported = (recorder.mimeType || requested || '').split(';')[0].trim().toLowerCase();
  return reported || 'audio/webm';
}

export function voiceNoteExtension(blobType: string): string {
  return VOICE_NOTE_EXTENSIONS[blobType] ?? 'webm';
}

export function formatVoiceNoteTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Upload a finished voice note through the platform's one upload helper (`audios` bucket).
 * Caller must have already checked size; Worker still enforces the 2 MB audio ceiling.
 */
export async function uploadVoiceNote(blob: Blob): Promise<UploadResult> {
  if (blob.size > VOICE_NOTE_MAX_BYTES) {
    throw new Error('VOICE_NOTE_TOO_LARGE');
  }
  const extension = voiceNoteExtension(blob.type);
  return uploadToR2('audios', blob, { filename: `audio.${extension}` });
}

/**
 * A public `/media/audios/{userId}/…` URL this member owns after upload.
 * Used by Worker routes before writing audio onto a post or comment.
 */
export function isOwnedVoiceNoteMediaUrl(url: string, userId: string): boolean {
  if (typeof url !== 'string' || !userId) return false;
  if (url.length > 2048) return false;
  const prefix = `/media/audios/${userId}/`;
  if (!url.startsWith(prefix)) return false;
  // No climb out of the member's folder.
  const rest = url.slice(prefix.length);
  if (!rest || rest.includes('..') || rest.includes('\\') || rest.includes('\0')) return false;
  return /^[A-Za-z0-9._%-]+$/.test(rest.split('/')[0] ?? '');
}
