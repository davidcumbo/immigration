/**
 * Shorts — R2 upload pipeline, zero-trust media validation and playback.
 *
 * Design notes that matter:
 *
 *  - Uploads are RESUMABLE R2 multipart uploads driven through the MEDIA binding. The
 *    Worker never buffers a whole video: each part streams straight into R2, so a 100 MB
 *    source costs the Worker one bounded part at a time and a dropped mobile connection
 *    only ever loses the part in flight. This deliberately does NOT hand the browser a
 *    presigned S3 URL — that would require putting R2 access keys somewhere the client
 *    can reach and a CORS-opened bucket. See PROVIDER NOTE at the bottom for how to swap
 *    in presigned direct-to-R2 later without touching any business logic.
 *
 *  - Nothing the browser says about the file is trusted. After the parts are assembled,
 *    probeMp4() reads the real bytes back out of R2 and parses the ISO-BMFF box tree for
 *    duration, dimensions and codecs. The declared MIME type, the file extension and any
 *    client-supplied metadata are all ignored.
 *
 *  - Quarantine is enforced by the DATABASE state machine, not by guessing from a path.
 *    A freshly uploaded object is unreachable because shorts.status is not 'published',
 *    and the playback token endpoint refuses to mint a token for it.
 */

import type { Env } from './index';

// Kept in sync with src/lib/shortsConfig.ts. The database's shorts_settings row is the
// real authority for anything that gates a write; these are the Worker's own hard ceilings
// so a settings row edited to something absurd still cannot make the Worker allocate
// unbounded memory or accept an unbounded object.
export const SHORTS_HARD_LIMITS = {
  MAX_SOURCE_BYTES: 100 * 1024 * 1024,
  // A part is buffered in memory to hand R2 a known length, so this ceiling is set by the
  // Worker's 128 MB isolate budget, not by R2 (which allows up to 5 GB per part).
  MAX_PART_BYTES: 16 * 1024 * 1024,
  MIN_PART_BYTES: 5 * 1024 * 1024,
  DEFAULT_PART_BYTES: 8 * 1024 * 1024,
  MAX_PARTS: 64,
  MAX_POSTER_BYTES: 1024 * 1024,
  MAX_DURATION_SECONDS: 900,
  PLAYBACK_TOKEN_TTL: 2 * 60 * 60,
  // Long enough that a viewer never re-fetches a segment mid-scroll, short enough that a
  // purge after a takedown is not fighting a year-long edge TTL.
  MEDIA_CACHE_SECONDS: 86400,
} as const;

// Only container formats we can actually parse are accepted. WebM/Matroska is rejected on
// purpose: without an EBML parser we could not verify its duration or dimensions, and
// accepting a file we cannot inspect would defeat the whole validation step.
const ACCEPTED_SOURCE_TYPES = new Set(['video/mp4', 'video/quicktime']);

const POSTER_CONTENT_TYPE = 'image/webp';

export interface ProbedMedia {
  durationSeconds: number;
  width: number;
  height: number;
  frameRate: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  hasVideo: boolean;
}

// --- ISO base media file format (MP4/MOV) parsing -------------------------------------
// Only the boxes needed to answer "is this really a short vertical video, and how long is
// it" are parsed. Everything else is skipped by size.

interface BoxHeader {
  type: string;
  size: number;
  headerSize: number;
}

function readBoxHeader(view: DataView, offset: number): BoxHeader | null {
  if (offset + 8 > view.byteLength) return null;
  let size = view.getUint32(offset);
  const type = String.fromCharCode(
    view.getUint8(offset + 4), view.getUint8(offset + 5),
    view.getUint8(offset + 6), view.getUint8(offset + 7)
  );
  let headerSize = 8;
  if (size === 1) {
    // 64-bit extended size. Anything above 2^53 is not a real file, and reading it as a
    // Number would silently lose precision, so treat it as malformed.
    if (offset + 16 > view.byteLength) return null;
    const high = view.getUint32(offset + 8);
    const low = view.getUint32(offset + 12);
    if (high > 0x1fffff) return null;
    size = high * 2 ** 32 + low;
    headerSize = 16;
  } else if (size === 0) {
    // "extends to end of file"
    size = view.byteLength - offset;
  }
  if (size < headerSize) return null;
  return { type, size, headerSize };
}

/** Walks the direct children of a container box, calling `visit` for each. */
function walkBoxes(
  view: DataView,
  start: number,
  end: number,
  visit: (header: BoxHeader, contentStart: number, contentEnd: number) => void
): void {
  let offset = start;
  // Bounded: a malformed file with thousands of zero-progress boxes must not spin here.
  let guard = 0;
  while (offset + 8 <= end && guard++ < 4096) {
    const header = readBoxHeader(view, offset);
    if (!header) return;
    const contentStart = offset + header.headerSize;
    const contentEnd = Math.min(offset + header.size, end);
    if (contentEnd <= contentStart) return;
    visit(header, contentStart, contentEnd);
    offset += header.size;
  }
}

function parseMoov(view: DataView, start: number, end: number): ProbedMedia | null {
  let timescale = 0;
  let duration = 0;
  let width = 0;
  let height = 0;
  let videoCodec: string | null = null;
  let audioCodec: string | null = null;
  let hasVideo = false;
  let frameRate: number | null = null;

  walkBoxes(view, start, end, (box, cs, ce) => {
    if (box.type === 'mvhd') {
      const version = view.getUint8(cs);
      if (version === 1) {
        timescale = view.getUint32(cs + 20);
        const high = view.getUint32(cs + 24);
        const low = view.getUint32(cs + 28);
        duration = high * 2 ** 32 + low;
      } else {
        timescale = view.getUint32(cs + 12);
        duration = view.getUint32(cs + 16);
      }
    } else if (box.type === 'trak') {
      let trackWidth = 0;
      let trackHeight = 0;
      let rotated = false;
      let sampleCount = 0;
      let trackDurationSeconds = 0;

      walkBoxes(view, cs, ce, (tbox, tcs, tce) => {
        if (tbox.type === 'tkhd') {
          const version = view.getUint8(tcs);
          // tkhd layout after the box header: version+flags (4), then the time block —
          // v0 is ctime(4) mtime(4) trackID(4) reserved(4) duration(4) = 20 bytes;
          // v1 widens ctime/mtime/duration to 8 bytes each = 32. `base` is the first byte
          // AFTER that block.
          const base = tcs + 4 + (version === 1 ? 32 : 20);
          // Then reserved(8) layer(2) alternate_group(2) volume(2) reserved(2) = 16 bytes,
          // and the 3x3 transformation matrix (36) sits immediately before width/height.
          // A phone shooting in portrait usually stores a landscape frame plus a 90°
          // rotation, so reading width/height alone would report the video as horizontal
          // and letterbox a perfectly good vertical clip.
          const matrixStart = base + 8 + 2 + 2 + 2 + 2;
          const a = view.getInt32(matrixStart) / 65536;
          const b = view.getInt32(matrixStart + 4) / 65536;
          rotated = Math.abs(a) < 0.01 && Math.abs(b) > 0.99;
          const dimStart = matrixStart + 36;
          if (dimStart + 8 <= tce) {
            trackWidth = view.getUint32(dimStart) / 65536;
            trackHeight = view.getUint32(dimStart + 4) / 65536;
          }
        } else if (tbox.type === 'mdia') {
          let mdhdTimescale = 0;
          let mdhdDuration = 0;
          walkBoxes(view, tcs, tce, (mbox, mcs, mce) => {
            if (mbox.type === 'mdhd') {
              const version = view.getUint8(mcs);
              if (version === 1) {
                mdhdTimescale = view.getUint32(mcs + 20);
                mdhdDuration = view.getUint32(mcs + 24) * 2 ** 32 + view.getUint32(mcs + 28);
              } else {
                mdhdTimescale = view.getUint32(mcs + 12);
                mdhdDuration = view.getUint32(mcs + 16);
              }
              if (mdhdTimescale > 0) trackDurationSeconds = mdhdDuration / mdhdTimescale;
            } else if (mbox.type === 'minf') {
              walkBoxes(view, mcs, mce, (nbox, ncs, nce) => {
                if (nbox.type !== 'stbl') return;
                walkBoxes(view, ncs, nce, (sbox, scs, sce) => {
                  if (sbox.type === 'stsd') {
                    // stsd: version/flags (4) + entry_count (4), then sample entries.
                    const entry = readBoxHeader(view, scs + 8);
                    if (!entry) return;
                    const codec = entry.type;
                    if (codec === 'avc1' || codec === 'avc3' || codec === 'hvc1' ||
                        codec === 'hev1' || codec === 'av01' || codec === 'vp09') {
                      videoCodec = codec;
                      hasVideo = true;
                    } else if (codec === 'mp4a' || codec === 'ac-3' || codec === 'ec-3' ||
                               codec === 'Opus' || codec === 'alac') {
                      audioCodec = codec;
                    }
                  } else if (sbox.type === 'stsz') {
                    // sample_size (4 after version/flags) then sample_count.
                    if (scs + 12 <= sce) sampleCount = view.getUint32(scs + 8);
                  }
                });
              });
            }
          });
        }
      });

      if (hasVideo && videoCodec && trackWidth > 0 && trackHeight > 0 && width === 0) {
        width = Math.round(rotated ? trackHeight : trackWidth);
        height = Math.round(rotated ? trackWidth : trackHeight);
        if (sampleCount > 0 && trackDurationSeconds > 0) {
          frameRate = Math.round((sampleCount / trackDurationSeconds) * 100) / 100;
        }
      }
    }
  });

  if (!timescale || !duration) return null;
  return {
    durationSeconds: Math.round((duration / timescale) * 100) / 100,
    width,
    height,
    frameRate,
    videoCodec,
    audioCodec,
    hasVideo,
  };
}

/**
 * Reads the assembled object back out of R2 and parses it. The `moov` box can legally sit
 * at either end of the file (phones and browsers do both), so this probes the head first
 * and then the tail, rather than assuming a faststart layout.
 */
export async function probeMp4(env: Env, key: string, size: number): Promise<
  { ok: true; media: ProbedMedia } | { ok: false; reason: string }
> {
  const HEAD = Math.min(size, 512 * 1024);
  const head = await env.MEDIA.get(key, { range: { offset: 0, length: HEAD } });
  if (!head) return { ok: false, reason: 'object_missing' };
  const headBytes = new Uint8Array(await head.arrayBuffer());
  const headView = new DataView(headBytes.buffer, headBytes.byteOffset, headBytes.byteLength);

  // Container check on the real bytes: every MP4/MOV starts with an `ftyp` box.
  const first = readBoxHeader(headView, 0);
  if (!first || first.type !== 'ftyp') return { ok: false, reason: 'not_an_mp4' };

  let moov: ProbedMedia | null = null;
  let moovOffset = -1;
  let moovSize = 0;
  walkBoxes(headView, 0, headBytes.byteLength, (box, cs, ce) => {
    if (box.type === 'moov' && moovOffset === -1) {
      moovOffset = cs;
      moovSize = ce - cs;
    }
  });

  if (moovOffset >= 0 && moovOffset + moovSize <= headBytes.byteLength) {
    moov = parseMoov(headView, moovOffset, moovOffset + moovSize);
  }

  if (!moov) {
    // Non-faststart file: the moov is at the end. Pull a bounded tail window and scan it.
    const TAIL = Math.min(size, 8 * 1024 * 1024);
    if (TAIL > 0 && size > HEAD) {
      const tail = await env.MEDIA.get(key, { range: { offset: size - TAIL, length: TAIL } });
      if (tail) {
        const tailBytes = new Uint8Array(await tail.arrayBuffer());
        const tailView = new DataView(tailBytes.buffer, tailBytes.byteOffset, tailBytes.byteLength);
        // The window starts mid-box, so walking from 0 is not reliable. Find the `moov`
        // fourcc directly and validate the header that precedes it.
        for (let i = 0; i + 8 <= tailBytes.byteLength && !moov; i++) {
          if (tailBytes[i + 4] === 0x6d && tailBytes[i + 5] === 0x6f &&
              tailBytes[i + 6] === 0x6f && tailBytes[i + 7] === 0x76) {
            const header = readBoxHeader(tailView, i);
            if (header && header.type === 'moov' && header.size > 8) {
              const cs = i + header.headerSize;
              const ce = Math.min(i + header.size, tailBytes.byteLength);
              if (ce > cs) moov = parseMoov(tailView, cs, ce);
            }
          }
        }
      }
    }
  }

  if (!moov) return { ok: false, reason: 'unreadable_metadata' };
  if (!moov.hasVideo) return { ok: false, reason: 'no_video_track' };
  if (!moov.width || !moov.height) return { ok: false, reason: 'dimensions_unreadable' };
  if (!(moov.durationSeconds > 0) || moov.durationSeconds > SHORTS_HARD_LIMITS.MAX_DURATION_SECONDS) {
    return { ok: false, reason: 'duration_out_of_range' };
  }
  return { ok: true, media: moov };
}

// --- Playback tokens ------------------------------------------------------------------
// A short-lived HMAC scoped to one short. It exists so the bucket is never directly
// addressable and so a takedown stops new playback within the token lifetime — not to
// authorize a public video to a specific person. Authorization happens once, at mint
// time, against the database.

async function hmacHex(data: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function mintPlaybackToken(shortId: string, env: Env, ttl = SHORTS_HARD_LIMITS.PLAYBACK_TOKEN_TTL): Promise<{ exp: number; sig: string }> {
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const sig = await hmacHex(`shorts-playback:${shortId}:${exp}`, env.SIGNING_SECRET);
  return { exp, sig };
}

export async function verifyPlaybackToken(
  shortId: string, exp: string | null, sig: string | null, env: Env
): Promise<boolean> {
  if (!exp || !sig || !/^\d{1,12}$/.test(exp)) return false;
  if (Number(exp) < Math.floor(Date.now() / 1000)) return false;
  const expected = await hmacHex(`shorts-playback:${shortId}:${exp}`, env.SIGNING_SECRET);
  return timingSafeEqual(expected, sig);
}

// --- Object key helpers ---------------------------------------------------------------
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Deliberately strict: no slashes, no dots beyond one extension, no traversal.
const MEDIA_FILE_RE = /^[a-z0-9][a-z0-9_-]{0,63}\.(mp4|m3u8|ts|m4s|webp|jpg)$/i;

export function isShortId(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/** Maps a public playback path to an R2 key, refusing anything outside the short's own namespace. */
export function resolvePlaybackKey(shortId: string, file: string): string | null {
  if (!isShortId(shortId) || !MEDIA_FILE_RE.test(file)) return null;
  if (file === 'poster.webp' || file === 'thumbnail.webp') {
    return `shorts/thumbnails/${shortId}/${file}`;
  }
  return `shorts/final/${shortId}/${file}`;
}

export function tempKeyFor(businessPageId: string, uploadId: string): string {
  return `shorts/temp/${businessPageId}/${uploadId}/source`;
}

export function finalKeyFor(shortId: string): string {
  return `shorts/final/${shortId}/video.mp4`;
}

export function posterKeyFor(shortId: string): string {
  return `shorts/thumbnails/${shortId}/poster.webp`;
}

// --- Poster validation ----------------------------------------------------------------
/**
 * The publish UI grabs a frame from the <video> element and hands over the PIXELS, never a
 * URL or a path — the server decides where it lands. This still re-checks the bytes: a
 * client that can post arbitrary content to an object we later serve as an image is an
 * XSS/content-sniffing problem regardless of who uploaded it.
 */
export function isWebp(bytes: Uint8Array): boolean {
  return bytes.length > 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
}

export const SHORTS_POSTER_CONTENT_TYPE = POSTER_CONTENT_TYPE;
export const SHORTS_ACCEPTED_SOURCE_TYPES = ACCEPTED_SOURCE_TYPES;

/*
 * PROVIDER NOTE — swapping the storage/processing/playback backends.
 *
 * The database never stores a URL, only an opaque object key, and every consumer goes
 * through the three seams below. Replacing R2 with Cloudflare Stream, Bunny or Mux is
 * therefore an edit to this file plus the playback route, not a rewrite of the feed,
 * ranking, moderation or UI:
 *
 *   VideoStorageProvider   -> tempKeyFor / finalKeyFor / posterKeyFor + the multipart
 *                             handlers in index.ts. A provider that ingests by URL would
 *                             hand back its own asset id and store it in shorts.video_path.
 *   VideoProcessingProvider-> currently PASSTHROUGH: the validated source is served as-is
 *                             (H.264/AAC MP4 with byte-range seeking behind Cloudflare's
 *                             cache). Workers cannot run FFmpeg, and this account has no
 *                             transcoding service, so adaptive-bitrate HLS is not
 *                             generated. The database already models it end to end:
 *                             shorts.playback_type ('mp4' | 'hls'), master_manifest_path,
 *                             and shorts_settings.processing_enabled. An external
 *                             transcoder only has to call shorts_attach_media() with a
 *                             master_manifest_path under shorts/final/{shortId}/ and every
 *                             player in the app switches to HLS for that row.
 *   PlaybackProvider       -> mintPlaybackToken / verifyPlaybackToken / resolvePlaybackKey.
 */
