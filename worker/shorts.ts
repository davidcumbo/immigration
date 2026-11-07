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
import { IMAGE_PROFILES, judgeImage, measureImage, storedImageType } from './imageProfile';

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
  /**
   * Playback-token lifetime, in seconds. THE one place this is configured.
   *
   * Long enough to open a Short, watch it, replay it, and come back to it a while later
   * without a new mint; short enough that a takedown stops playback promptly, since the
   * media route deliberately does not re-check the database per request. It is safe to
   * shorten because the client now renews on its own — it re-mints whenever a token is
   * within `tokenSafetyMarginSeconds` of expiry (src/lib/shortsConfig.ts) and once more if
   * a media request is refused. Nothing persists a token, so no stored value can go stale.
   */
  PLAYBACK_TOKEN_TTL: 30 * 60,
  // Long enough that a viewer never re-fetches a segment mid-scroll, short enough that a
  // purge after a takedown is not fighting a year-long edge TTL.
  MEDIA_CACHE_SECONDS: 86400,
} as const;

/**
 * The DELIVERY PROFILE — what a Short's bytes must look like before they may be served.
 *
 * The source used to be served exactly as uploaded, which is how the catalogue came to hold
 * 15 Mbps 1080p files of 70 MB and fragmented DASH downloads: both valid MP4s, both a bad
 * experience on a phone on mobile data. The browser now compresses before it uploads
 * (src/lib/shortsCompression.ts), but that is a convenience and proves nothing — a modified
 * client can send whatever it likes. THIS is the control: the limits are applied to what
 * probeMp4() measured in the object that actually landed in R2, and anything outside them is
 * deleted before a row can ever point at it.
 *
 * Kept in step with SHORTS_DELIVERY in src/lib/shortsConfig.ts. The ceilings here sit a
 * little above the encoder's targets there, so an honest client's output always passes.
 */
export const SHORTS_DELIVERY_PROFILE = {
  /** Whole-file average, audio included: size * 8 / duration. */
  MAX_AVERAGE_BITRATE: 3_500_000,
  /** The frame must fit a 720p box in either orientation; a few pixels of encoder padding are tolerated. */
  MAX_SHORT_SIDE: 736,
  MAX_LONG_SIDE: 1296,
  MAX_FRAME_RATE: 31,
  /** Bitrate is not a meaningful measure of a clip this small; a flat size ceiling applies instead. */
  SMALL_FILE_BYTES: 1024 * 1024,
} as const;

export type DeliveryRejection =
  | 'delivery_fragmented'
  | 'delivery_not_faststart'
  | 'delivery_codec'
  | 'delivery_dimensions'
  | 'delivery_frame_rate'
  | 'delivery_bitrate';

/**
 * Applies the delivery profile to MEASURED facts. Pure, so every boundary is unit-tested
 * without an R2 object. Returns the first reason the file may not be served, or null.
 */
export function checkDeliveryProfile(media: ProbedMedia, sizeBytes: number): DeliveryRejection | null {
  // A fragmented file plays through MSE and little else reliably; as a plain progressive
  // source it is the least portable thing an MP4 can be.
  if (media.fragmented) return 'delivery_fragmented';
  // The index must come first, or a player has to fetch the END of the file before it can
  // show a single frame.
  if (!media.fastStart) return 'delivery_not_faststart';
  // H.264 is the one video codec every phone this platform serves can decode.
  if (media.videoCodec !== 'avc1' && media.videoCodec !== 'avc3') return 'delivery_codec';
  // Only AAC is accepted when there is sound at all; a silent clip is fine.
  if (media.audioCodec && media.audioCodec !== 'mp4a') return 'delivery_codec';

  const shortSide = Math.min(media.width, media.height);
  const longSide = Math.max(media.width, media.height);
  if (shortSide > SHORTS_DELIVERY_PROFILE.MAX_SHORT_SIDE || longSide > SHORTS_DELIVERY_PROFILE.MAX_LONG_SIDE) {
    return 'delivery_dimensions';
  }
  if (media.frameRate !== null && media.frameRate > SHORTS_DELIVERY_PROFILE.MAX_FRAME_RATE) {
    return 'delivery_frame_rate';
  }
  if (sizeBytes > SHORTS_DELIVERY_PROFILE.SMALL_FILE_BYTES) {
    const averageBitrate = (sizeBytes * 8) / media.durationSeconds;
    if (!(averageBitrate <= SHORTS_DELIVERY_PROFILE.MAX_AVERAGE_BITRATE)) return 'delivery_bitrate';
  }
  return null;
}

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
  /** Carries an `mvex` box: the samples live in `moof` fragments, not in one index. */
  fragmented: boolean;
  /** The `moov` index precedes the media data, so playback can begin on the first bytes. */
  fastStart: boolean;
}

/**
 * What a fragmented file needs before its real duration can be worked out. A fragmented
 * MP4 (one carrying an `mvex` box) keeps empty sample tables in `moov` and puts the actual
 * timing in the `moof` headers spread through the file, so `mvhd`/`mdhd` both read 0 and
 * the duration has to be summed from the fragments instead.
 */
interface FragmentPlan {
  videoTrackId: number;
  /** The video track's own mdhd timescale — fragment durations are counted in its ticks. */
  videoTimescale: number;
  /** trex default_sample_duration for that track, used when a fragment omits its own. */
  defaultSampleDuration: number;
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

/**
 * Runs a box parser over bytes the uploader chose. The parsers read each field at the offset
 * the format defines, and a box shorter than its own layout (a truncated file, or one built to
 * be) runs those reads past the end of the buffer, where DataView throws RangeError. That is a
 * malformed file, not a fault of the server: it is answered as unreadable (null) so the upload
 * routes take their refusal path — delete the object, abort the session — instead of a 500 that
 * skips the cleanup and leaves the unmeasured object in the bucket.
 */
function withinBounds<T>(parse: () => T): T | null {
  try {
    return parse();
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

function parseMoov(
  view: DataView, start: number, end: number
): { media: ProbedMedia; fragmentPlan: FragmentPlan | null } | null {
  return withinBounds(() => parseMoovBoxes(view, start, end));
}

function parseMoovBoxes(
  view: DataView, start: number, end: number
): { media: ProbedMedia; fragmentPlan: FragmentPlan | null } | null {
  let timescale = 0;
  let duration = 0;
  let width = 0;
  let height = 0;
  let videoCodec: string | null = null;
  let audioCodec: string | null = null;
  let hasVideo = false;
  let frameRate: number | null = null;
  // Fallback for a movie header whose duration was never filled in but whose track header
  // was. Captured from the first video track only.
  let videoTrackDurationSeconds = 0;
  // Set only for a FRAGMENTED file, where both headers read 0 and the timing lives in the
  // `moof` boxes instead — see FragmentPlan.
  let videoTrackId = 0;
  let videoTimescale = 0;
  let isFragmented = false;
  const trexDefaults = new Map<number, number>();

  walkBoxes(view, start, end, (box, cs, ce) => {
    if (box.type === 'mvex') {
      // The marker that this is a fragmented file: sample tables in `moov` are empty and
      // the real samples are described by the fragments.
      isFragmented = true;
      walkBoxes(view, cs, ce, (xbox, xcs) => {
        if (xbox.type !== 'trex') return;
        // trex: version/flags(4), track_ID(4), sample_description_index(4),
        // default_sample_duration(4), ...
        trexDefaults.set(view.getUint32(xcs + 4), view.getUint32(xcs + 12));
      });
    } else if (box.type === 'mvhd') {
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
      let trackId = 0;
      let trackTimescale = 0;

      walkBoxes(view, cs, ce, (tbox, tcs, tce) => {
        if (tbox.type === 'tkhd') {
          const version = view.getUint8(tcs);
          // track_ID sits right after version/flags(4) and the two creation/modification
          // times, which v1 widens from 4 to 8 bytes each.
          trackId = view.getUint32(tcs + 4 + (version === 1 ? 16 : 8));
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
              trackTimescale = mdhdTimescale;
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
        videoTrackDurationSeconds = trackDurationSeconds;
        videoTrackId = trackId;
        videoTimescale = trackTimescale;
        if (sampleCount > 0 && trackDurationSeconds > 0) {
          frameRate = Math.round((sampleCount / trackDurationSeconds) * 100) / 100;
        }
      }
    }
  });

  const movieDurationSeconds = timescale && duration ? duration / timescale : 0;
  const durationSeconds = movieDurationSeconds > 0 ? movieDurationSeconds : videoTrackDurationSeconds;

  // A fragmented file legitimately has no duration here; the caller sums the fragments.
  // Anything else with no duration is unreadable and must not be accepted.
  const needsFragmentScan = !(durationSeconds > 0) && isFragmented && videoTrackId > 0 && videoTimescale > 0;
  if (!(durationSeconds > 0) && !needsFragmentScan) return null;

  return {
    media: {
      durationSeconds: Math.round(durationSeconds * 100) / 100,
      width,
      height,
      frameRate,
      videoCodec,
      audioCodec,
      hasVideo,
      // Both are container-level facts the caller fills in once it knows where the boxes
      // sit; the pessimistic defaults mean a path that forgets to cannot pass the profile.
      fragmented: isFragmented,
      fastStart: false,
    },
    fragmentPlan: needsFragmentScan
      ? {
          videoTrackId,
          videoTimescale,
          defaultSampleDuration: trexDefaults.get(videoTrackId) ?? 0,
        }
      : null,
  };
}

/** Sums one `moof`'s sample durations for the video track, in that track's own ticks. */
function parseMoofDuration(
  view: DataView, start: number, end: number, plan: FragmentPlan
): { ticks: number; samples: number } {
  let ticks = 0;
  let samples = 0;

  walkBoxes(view, start, end, (box, cs, ce) => {
    if (box.type !== 'traf') return;

    let trackId = 0;
    let trafDefaultDuration = 0;
    const truns: Array<{ offset: number; limit: number }> = [];

    walkBoxes(view, cs, ce, (tbox, tcs, tce) => {
      if (tbox.type === 'tfhd') {
        const flags = view.getUint32(tcs) & 0xffffff;
        trackId = view.getUint32(tcs + 4);
        // Optional fields follow track_ID in a fixed order; each present flag shifts the
        // next one along, so the offset has to be accumulated rather than assumed.
        let cursor = tcs + 8;
        if (flags & 0x000001) cursor += 8; // base_data_offset
        if (flags & 0x000002) cursor += 4; // sample_description_index
        if (flags & 0x000008) {
          if (cursor + 4 <= tce) trafDefaultDuration = view.getUint32(cursor);
        }
      } else if (tbox.type === 'trun') {
        truns.push({ offset: tcs, limit: tce });
      }
    });

    if (trackId !== plan.videoTrackId) return;

    for (const trun of truns) {
      const flags = view.getUint32(trun.offset) & 0xffffff;
      const sampleCount = view.getUint32(trun.offset + 4);
      samples += sampleCount;

      if (flags & 0x000100) {
        // Per-sample durations are present, so sum the real values.
        let cursor = trun.offset + 8;
        if (flags & 0x000001) cursor += 4; // data_offset
        if (flags & 0x000004) cursor += 4; // first_sample_flags
        const stride =
          4 +
          ((flags & 0x000200) ? 4 : 0) +
          ((flags & 0x000400) ? 4 : 0) +
          ((flags & 0x000800) ? 4 : 0);
        for (let i = 0; i < sampleCount && cursor + 4 <= trun.limit; i++) {
          ticks += view.getUint32(cursor);
          cursor += stride;
        }
      } else {
        // Otherwise every sample runs for the fragment's (or the movie's) default.
        const fallback = trafDefaultDuration || plan.defaultSampleDuration;
        ticks += sampleCount * fallback;
      }
    }
  });

  return { ticks, samples };
}

// A Short that needed more fragments than this is not a Short. Bounding the walk keeps the
// number of R2 round trips (and the Worker's CPU time) finite for a hostile file.
const MAX_FRAGMENTS_SCANNED = 1024;

/**
 * Largest `moof` header the fragment walk will read whole. A real one describes a few seconds
 * of samples and runs to kilobytes; even a whole-file single fragment of a long clip stays well
 * under this. The size comes from the file's own header, so without a bound a crafted box
 * claiming ~100 MB would make the Worker buffer that much from R2 to read it.
 */
const MAX_MOOF_BYTES = 1024 * 1024;

/**
 * Walks a fragmented file's top-level boxes to total up its real duration.
 *
 * Only the `moof` headers are read; the `mdat` payloads between them are skipped by size,
 * so this costs a handful of small ranged reads rather than pulling the whole object into
 * the isolate. Returns null if the walk could not be completed, which the caller treats as
 * a rejection — a partial sum would under-report the duration and let an over-long video
 * through the limit.
 */
async function probeFragmentedDuration(
  env: Env, key: string, size: number, plan: FragmentPlan
): Promise<{ durationSeconds: number; frameRate: number | null } | null> {
  // Big enough to hold a typical `moof` outright (they run to a couple of KB), small
  // enough that the `mdat` between them costs only its 8-byte header rather than a chunk
  // of the payload we are skipping anyway. A larger fragment falls back to a second,
  // exact-sized read below.
  const WINDOW = 8 * 1024;
  let offset = 0;
  let ticks = 0;
  let samples = 0;
  let scanned = 0;

  while (offset + 8 <= size) {
    if (scanned++ > MAX_FRAGMENTS_SCANNED) return null;

    const length = Math.min(WINDOW, size - offset);
    const chunk = await env.MEDIA.get(key, { range: { offset, length } });
    if (!chunk) return null;
    const bytes = new Uint8Array(await chunk.arrayBuffer());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    const header = readBoxHeader(view, 0);
    if (!header) return null;

    if (header.type === 'moof') {
      let moofView = view;
      let contentEnd = Math.min(header.size, bytes.byteLength);
      if (header.size > bytes.byteLength) {
        // Rare, but a fragment can carry more sample metadata than the probe window holds.
        // Refused rather than read when its declared size is beyond any real fragment header.
        if (header.size > MAX_MOOF_BYTES) return null;
        const full = await env.MEDIA.get(key, { range: { offset, length: header.size } });
        if (!full) return null;
        const fullBytes = new Uint8Array(await full.arrayBuffer());
        moofView = new DataView(fullBytes.buffer, fullBytes.byteOffset, fullBytes.byteLength);
        contentEnd = Math.min(header.size, fullBytes.byteLength);
      }
      const fragment = withinBounds(() => parseMoofDuration(moofView, header.headerSize, contentEnd, plan));
      if (!fragment) return null;
      ticks += fragment.ticks;
      samples += fragment.samples;
    }

    offset += header.size;
  }

  if (!(ticks > 0)) return null;
  const durationSeconds = ticks / plan.videoTimescale;
  if (!(durationSeconds > 0)) return null;

  return {
    durationSeconds: Math.round(durationSeconds * 100) / 100,
    frameRate: samples > 0 ? Math.round((samples / durationSeconds) * 100) / 100 : null,
  };
}

/**
 * Largest index (`moov`) the probe will read. A 30-minute 30 fps clip with audio needs a
 * few megabytes; anything claiming far more than this is not a video worth parsing.
 */
const MAX_MOOV_BYTES = 24 * 1024 * 1024;

/**
 * Reads the assembled object back out of R2 and parses it. The `moov` box can legally sit
 * at either end of the file (phones and browsers do both), so this probes the head first
 * and then the tail, rather than assuming a faststart layout.
 */
export async function probeMp4(
  env: Env, key: string, size: number,
  /** Longest video this caller accepts. Defaults to the Shorts hard ceiling. */
  maxDurationSeconds: number = SHORTS_HARD_LIMITS.MAX_DURATION_SECONDS,
): Promise<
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

  let parsed: { media: ProbedMedia; fragmentPlan: FragmentPlan | null } | null = null;
  let moovOffset = -1;
  let moovSize = 0;
  let mdatOffset = -1;
  walkBoxes(headView, 0, headBytes.byteLength, (box, cs) => {
    if (box.type === 'moov' && moovOffset === -1) {
      moovOffset = cs;
      // The box's OWN size, from its header — not the part of it the head window happens to
      // hold. The index of a long video runs to megabytes (one entry per frame and per audio
      // packet), and measuring it by the window is what made such a file parse as truncated.
      moovSize = box.size - box.headerSize;
    } else if (box.type === 'mdat' && mdatOffset === -1) {
      mdatOffset = cs;
    }
  });
  // Decided from where the boxes sit in the real bytes, never from anything declared: the
  // index is "first" only if it was found in the head window ahead of any media data.
  const fastStart = moovOffset >= 0 && (mdatOffset === -1 || moovOffset < mdatOffset);

  if (moovOffset >= 0 && moovOffset + moovSize <= headBytes.byteLength) {
    parsed = parseMoov(headView, moovOffset, moovOffset + moovSize);
  } else if (moovOffset >= 0 && moovSize > 0 && moovSize <= MAX_MOOV_BYTES && moovOffset + moovSize <= size) {
    // Fast-start, but the index is larger than the head window: read exactly the index.
    // Bounded, so a header claiming a gigabyte of index cannot make the Worker allocate it.
    const whole = await env.MEDIA.get(key, { range: { offset: moovOffset, length: moovSize } });
    if (whole) {
      const moovBytes = new Uint8Array(await whole.arrayBuffer());
      const moovView = new DataView(moovBytes.buffer, moovBytes.byteOffset, moovBytes.byteLength);
      parsed = parseMoov(moovView, 0, moovBytes.byteLength);
    }
  }

  if (!parsed) {
    // Non-faststart file: the moov is at the end. Pull a bounded tail window and scan it.
    const TAIL = Math.min(size, 8 * 1024 * 1024);
    if (TAIL > 0 && size > HEAD) {
      const tail = await env.MEDIA.get(key, { range: { offset: size - TAIL, length: TAIL } });
      if (tail) {
        const tailBytes = new Uint8Array(await tail.arrayBuffer());
        const tailView = new DataView(tailBytes.buffer, tailBytes.byteOffset, tailBytes.byteLength);
        // The window starts mid-box, so walking from 0 is not reliable. Find the `moov`
        // fourcc directly and validate the header that precedes it.
        for (let i = 0; i + 8 <= tailBytes.byteLength && !parsed; i++) {
          if (tailBytes[i + 4] === 0x6d && tailBytes[i + 5] === 0x6f &&
              tailBytes[i + 6] === 0x6f && tailBytes[i + 7] === 0x76) {
            const header = readBoxHeader(tailView, i);
            if (header && header.type === 'moov' && header.size > 8) {
              const cs = i + header.headerSize;
              const ce = Math.min(i + header.size, tailBytes.byteLength);
              if (ce > cs) parsed = parseMoov(tailView, cs, ce);
            }
          }
        }
      }
    }
  }

  if (!parsed) return { ok: false, reason: 'unreadable_metadata' };
  const { media, fragmentPlan } = parsed;
  media.fragmented = media.fragmented || fragmentPlan !== null;
  media.fastStart = fastStart;

  if (!media.hasVideo) return { ok: false, reason: 'no_video_track' };
  if (!media.width || !media.height) return { ok: false, reason: 'dimensions_unreadable' };

  // A fragmented file (what a download straight off an adaptive-streaming player usually
  // is) carries no duration in its headers, so it is summed from the fragments here.
  if (fragmentPlan) {
    const fragments = await probeFragmentedDuration(env, key, size, fragmentPlan);
    if (!fragments) return { ok: false, reason: 'unreadable_metadata' };
    media.durationSeconds = fragments.durationSeconds;
    if (media.frameRate === null) media.frameRate = fragments.frameRate;
  }

  if (!(media.durationSeconds > 0) || media.durationSeconds > maxDurationSeconds) {
    return { ok: false, reason: 'duration_out_of_range' };
  }
  return { ok: true, media };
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

/**
 * The scope-agnostic form, so a second media type does not need a second copy of the HMAC.
 * `scope` is part of the signed string, which is what stops a token minted for one kind of
 * media being replayed against another that happens to share an id.
 *
 * Story videos use this with the 'story-playback' scope (see worker/storyVideo.ts). Shorts
 * keep the exact string they always signed — see the two wrappers below.
 */
export async function mintMediaToken(
  scope: string, resourceId: string, env: Env, ttl: number
): Promise<{ exp: number; sig: string }> {
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const sig = await hmacHex(`${scope}:${resourceId}:${exp}`, env.SIGNING_SECRET);
  return { exp, sig };
}

export async function verifyMediaToken(
  scope: string, resourceId: string, exp: string | null, sig: string | null, env: Env
): Promise<boolean> {
  if (!exp || !sig || !/^\d{1,12}$/.test(exp)) return false;
  if (Number(exp) < Math.floor(Date.now() / 1000)) return false;
  const expected = await hmacHex(`${scope}:${resourceId}:${exp}`, env.SIGNING_SECRET);
  return timingSafeEqual(expected, sig);
}

// `shorts-playback` is kept verbatim as the scope: changing it would invalidate every token
// already in a viewer's hands mid-session.
export async function mintPlaybackToken(shortId: string, env: Env, ttl = SHORTS_HARD_LIMITS.PLAYBACK_TOKEN_TTL): Promise<{ exp: number; sig: string }> {
  return mintMediaToken('shorts-playback', shortId, env, ttl);
}

export async function verifyPlaybackToken(
  shortId: string, exp: string | null, sig: string | null, env: Env
): Promise<boolean> {
  return verifyMediaToken('shorts-playback', shortId, exp, sig, env);
}

// --- Object key helpers ---------------------------------------------------------------
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Deliberately strict: no slashes, no dots beyond one extension, no traversal.
const MEDIA_FILE_RE = /^[a-z0-9][a-z0-9_-]{0,63}\.(mp4|m3u8|ts|m4s|webp|jpg|png)$/i;

/**
 * The exact still-image filenames that live under a short's thumbnails prefix. An explicit
 * allowlist rather than an extension test: this decides which of TWO namespaces a request
 * is routed into, so it must never be loosely matched.
 */
const THUMBNAIL_FILES = new Set([
  'poster.webp', 'poster.jpg', 'poster.png',
  'thumbnail.webp', 'thumbnail.jpg', 'thumbnail.png',
]);

export function isShortId(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

/** Maps a public playback path to an R2 key, refusing anything outside the short's own namespace. */
export function resolvePlaybackKey(shortId: string, file: string): string | null {
  if (!isShortId(shortId) || !MEDIA_FILE_RE.test(file)) return null;
  if (THUMBNAIL_FILES.has(file)) {
    return `shorts/thumbnails/${shortId}/${file}`;
  }
  return `shorts/final/${shortId}/${file}`;
}

/**
 * What a poster's bytes actually are, or null if they are not an image we accept.
 *
 * WHY THIS IS NOT JUST isWebp(). Safari does not implement
 * `canvas.toBlob(..., 'image/webp')` — it ignores the request and silently returns a PNG,
 * with no error. Requiring WebP therefore meant NO short posted from an iPhone ever got a
 * poster: the upload succeeded, the poster route answered 415, and `poster_path` stayed
 * null. That is also what stranded such a short in the discovery row, which used to treat
 * "no poster" as "not playable".
 *
 * The bytes are still checked rather than trusted — this object is served as an image, and
 * a client able to store arbitrary content under an image URL is a content-sniffing problem
 * regardless of who uploaded it. The Content-Type written to R2 comes from THIS sniff of the
 * real bytes, never from the request header.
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

export type PosterRefusal = 'poster_format' | 'image_unreadable' | 'image_too_large' | 'image_dimensions';

/**
 * Whether a poster frame may be stored, and under which Content-Type — the gate both poster
 * routes (Shorts and video stories) apply before anything is written.
 *
 * A magic-byte sniff says only WHAT the file claims to be. The image profile
 * (worker/imageProfile.ts) is what every other image upload goes through, and it reads the
 * dimensions out of the bytes: a few hundred bytes of WebP can declare 16383×16383 pixels, a
 * decompression bomb for every browser that draws the poster. A poster is never re-encoded
 * here — it is a frame grabbed from a video that already passed the delivery profile (720p at
 * most), so an honest one is always accepted as sent, and anything the profile would not accept
 * as it is gets refused.
 */
export function judgePosterImage(
  bytes: Uint8Array,
): { ok: true; contentType: string } | { ok: false; reason: PosterRefusal } {
  const sniffed = sniffPosterContentType(bytes);
  if (!sniffed) return { ok: false, reason: 'poster_format' };
  const measured = measureImage(bytes);
  const verdict = judgeImage(measured, bytes.byteLength, IMAGE_PROFILES.standard);
  if (verdict.action === 'reject') return { ok: false, reason: verdict.reason };
  if (verdict.action !== 'accept') return { ok: false, reason: 'image_dimensions' };
  // The stored type is the MEASURED format's, which must also be the one the sniff saw.
  const stored = measured ? storedImageType(measured.format) : null;
  if (!stored || stored.contentType !== sniffed) return { ok: false, reason: 'image_unreadable' };
  return { ok: true, contentType: stored.contentType };
}

/** File extension for a sniffed poster type. Must stay in step with THUMBNAIL_FILES. */
export function posterExtensionFor(contentType: string): string {
  if (contentType === 'image/jpeg') return 'jpg';
  if (contentType === 'image/png') return 'png';
  return 'webp';
}

export function tempKeyFor(businessPageId: string, uploadId: string): string {
  return `shorts/temp/${businessPageId}/${uploadId}/source`;
}

export function finalKeyFor(shortId: string): string {
  return `shorts/final/${shortId}/video.mp4`;
}

export function posterKeyFor(shortId: string, extension = 'webp'): string {
  return `shorts/thumbnails/${shortId}/poster.${extension}`;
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
