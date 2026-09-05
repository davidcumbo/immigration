/**
 * Video stories — keys, limits and playback tokens.
 *
 * This module is deliberately thin. Everything hard about accepting a video from an
 * untrusted browser already exists in `shorts.ts` and is REUSED, not reimplemented:
 *
 *   probeMp4()        reads the assembled object back out of R2 and parses the real
 *                     ISO-BMFF box tree for duration/dimensions/codecs. A story video goes
 *                     through the identical zero-trust check a Short does.
 *   isWebp()          re-validates the poster bytes, because that object is later served
 *                     as an image.
 *   mintMediaToken()/ the same HMAC, under a different scope string so a Shorts token can
 *   verifyMediaToken() never be replayed against a story and vice versa.
 *
 * What is genuinely different is ownership and scale. A Short belongs to a business page
 * and can run to 15 minutes and 100 MB; a story belongs to a PERSON, runs to 30 seconds,
 * and disappears in 48 hours. So the limits are its own, and the database functions it
 * drives (`story_video_*`) are user-scoped rather than page-scoped.
 *
 * KEY LAYOUT — every object lives under `stories/`, which carries the R2 lifecycle rule
 * that expires story media after 4 days (docs/story-media-lifecycle.md). That prefix is the
 * whole reason an expired story's bytes actually leave the bucket; nothing in Postgres can
 * reach R2, so the row deletion alone never could.
 */

import type { Env } from './index';
import { mintMediaToken, verifyMediaToken } from './shorts';

export const STORY_VIDEO_LIMITS = {
  /**
   * 30 seconds. The cap is applied in three independent places, on purpose: the composer
   * rejects an over-long file before spending the user's mobile data, THIS module bounds
   * what the Worker will accept, and `story_video_complete_upload` re-applies it to the
   * duration measured out of the assembled bytes. Only the last one is a security control.
   */
  MAX_DURATION_SECONDS: 30,
  /** 30 s of phone video. Matches the ceiling in story_video_begin_upload. */
  MAX_SOURCE_BYTES: 30 * 1024 * 1024,
  /** A part is buffered whole to give R2 a known length, so this is an isolate-memory bound. */
  MAX_PART_BYTES: 16 * 1024 * 1024,
  DEFAULT_PART_BYTES: 8 * 1024 * 1024,
  /** MAX_SOURCE_BYTES / DEFAULT_PART_BYTES rounded up, with headroom for a smaller part size. */
  MAX_PARTS: 8,
  MAX_POSTER_BYTES: 1024 * 1024,
  /**
   * Deliberately shorter than the Shorts token's 30 minutes. A story is watched once, now;
   * it does not get browsed back to the way a Short does, and a shorter window means a
   * story deleted by its author stops playing sooner for anyone already holding a token.
   */
  PLAYBACK_TOKEN_TTL: 10 * 60,
  /**
   * Shorter than the Shorts cache too, and for a concrete reason: story objects are removed
   * by an R2 lifecycle rule after 4 days, and an edge entry outliving its object would serve
   * bytes for a story that no longer exists anywhere else.
   */
  MEDIA_CACHE_SECONDS: 3600,
} as const;

/** Scope string mixed into the HMAC. Never reuse the Shorts scope here. */
const PLAYBACK_SCOPE = 'story-playback';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isStoryId(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

// --- Object keys ----------------------------------------------------------------------
// These four functions are the ONLY place a story object key is constructed. The database
// re-derives the same strings in `story_video_attach_media` and refuses to store a path
// that does not match, so a compromised client cannot point its row at another user's
// object.

/** Quarantine. The multipart upload assembles here and is deleted once promoted. */
export function storyTempKeyFor(userId: string, uploadId: string): string {
  return `stories/temp/${userId}/${uploadId}/source`;
}

/** The published video. Token-gated: reachable only through /story-media/. */
export function storyVideoKeyFor(storyId: string): string {
  return `stories/video/${storyId}/video.mp4`;
}

/**
 * The poster frame. Namespaced by USER, unlike the video, because it is served on the
 * public /media/ route and its key is what goes into `turismo_posts.media_url` — the same
 * shape every image story already has, which is what lets the coverflow strip, the feed
 * card and the map pin render a video story without knowing it is one.
 */
export function storyPosterKeyFor(userId: string, storyId: string, extension = 'webp'): string {
  return `stories/${userId}/${storyId}/poster.${extension}`;
}

/** Every poster key a story could legally have, newest-format first. */
export function storyPosterCandidateKeys(userId: string, storyId: string): string[] {
  return ['webp', 'jpg', 'png'].map((ext) => storyPosterKeyFor(userId, storyId, ext));
}

/**
 * What a poster's bytes actually are, or null if they are not an image we accept.
 *
 * WHY THIS IS NOT JUST isWebp(). Safari does not implement
 * `canvas.toBlob(..., 'image/webp')` — it silently hands back a PNG instead, with no error
 * and no warning. Requiring WebP therefore made publishing a video story IMPOSSIBLE on
 * every iPhone: the video uploaded and validated fine, then the poster was rejected 415 and
 * the story could never leave 'draft'. (Shorts survive the same browser quirk only because
 * their poster is best-effort; a story's poster is its `media_url`, so it cannot be.)
 *
 * The bytes are still checked rather than trusted — this object is served as an image, and
 * a client that could store arbitrary content under an image URL is a content-sniffing
 * problem no matter who uploaded it. The Content-Type stored in R2 comes from THIS sniff,
 * never from the request header.
 */
export function sniffPosterContentType(bytes: Uint8Array): string | null {
  // RIFF....WEBP
  if (bytes.length > 12 &&
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return 'image/webp';
  }
  // JPEG: FF D8 FF
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A — what Safari actually returns when asked for WebP.
  if (bytes.length > 8 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return 'image/png';
  }
  return null;
}

/** File extension for a sniffed poster type. Part of the key, so the DB check must match it. */
export function posterExtensionFor(contentType: string): string {
  if (contentType === 'image/jpeg') return 'jpg';
  if (contentType === 'image/png') return 'png';
  return 'webp';
}

/** Maps a /story-media/ path to an R2 key, refusing anything outside the story's namespace. */
export function resolveStoryPlaybackKey(storyId: string, file: string): string | null {
  if (!isStoryId(storyId)) return null;
  // Only the one file is reachable. Stories have no HLS variant and no thumbnail ladder, so
  // there is nothing to be permissive about.
  if (file !== 'video.mp4') return null;
  return storyVideoKeyFor(storyId);
}

// --- Playback tokens -------------------------------------------------------------------

export function mintStoryPlaybackToken(
  storyId: string, env: Env, ttl: number = STORY_VIDEO_LIMITS.PLAYBACK_TOKEN_TTL
): Promise<{ exp: number; sig: string }> {
  return mintMediaToken(PLAYBACK_SCOPE, storyId, env, ttl);
}

export function verifyStoryPlaybackToken(
  storyId: string, exp: string | null, sig: string | null, env: Env
): Promise<boolean> {
  return verifyMediaToken(PLAYBACK_SCOPE, storyId, exp, sig, env);
}
