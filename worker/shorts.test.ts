import { describe, it, expect } from 'vitest';
import {
  SHORTS_HARD_LIMITS,
  finalKeyFor,
  isShortId,
  isWebp,
  judgePosterImage,
  mintPlaybackToken,
  posterExtensionFor,
  posterKeyFor,
  probeMp4,
  checkDeliveryProfile,
  SHORTS_DELIVERY_PROFILE,
  type ProbedMedia,
  resolvePlaybackKey,
  sniffPosterContentType,
  tempKeyFor,
  verifyPlaybackToken,
} from './shorts';
import type { Env } from './index';

const env = { SIGNING_SECRET: 'shorts-test-secret' } as unknown as Env;

const SHORT_ID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
const OTHER_ID = '11111111-2222-3333-4444-555555555555';

// --- Path handling: the object-key attack surface ---------------------------------------
describe('resolvePlaybackKey', () => {
  it('maps a video file into the short own namespace', () => {
    expect(resolvePlaybackKey(SHORT_ID, 'video.mp4')).toBe(`shorts/final/${SHORT_ID}/video.mp4`);
  });

  it('maps a poster into the thumbnails namespace', () => {
    expect(resolvePlaybackKey(SHORT_ID, 'poster.webp')).toBe(`shorts/thumbnails/${SHORT_ID}/poster.webp`);
  });

  // Safari cannot encode WebP, so a poster legitimately arrives as JPEG or PNG. Both must
  // resolve into the SAME thumbnails namespace — routing them to shorts/final/ instead
  // would quietly 404 every poster from an iPhone.
  it('maps JPEG and PNG posters into the thumbnails namespace too', () => {
    expect(resolvePlaybackKey(SHORT_ID, 'poster.jpg')).toBe(`shorts/thumbnails/${SHORT_ID}/poster.jpg`);
    expect(resolvePlaybackKey(SHORT_ID, 'poster.png')).toBe(`shorts/thumbnails/${SHORT_ID}/poster.png`);
    expect(resolvePlaybackKey(SHORT_ID, 'thumbnail.jpg')).toBe(`shorts/thumbnails/${SHORT_ID}/thumbnail.jpg`);
  });

  it('routes only the exact thumbnail names — a lookalike stays in the video namespace', () => {
    // The allowlist decides which of two prefixes a request reaches, so it must not be a
    // loose "ends in an image extension" test.
    expect(resolvePlaybackKey(SHORT_ID, 'poster2.webp')).toBe(`shorts/final/${SHORT_ID}/poster2.webp`);
    expect(resolvePlaybackKey(SHORT_ID, 'my-poster.png')).toBe(`shorts/final/${SHORT_ID}/my-poster.png`);
  });

  it('refuses path traversal in the file segment', () => {
    expect(resolvePlaybackKey(SHORT_ID, '../../private/journey/secret.pdf')).toBeNull();
    expect(resolvePlaybackKey(SHORT_ID, '..%2Fvideo.mp4')).toBeNull();
    expect(resolvePlaybackKey(SHORT_ID, 'a/b.mp4')).toBeNull();
  });

  it('refuses a non-uuid short id, so no other prefix can be addressed', () => {
    expect(resolvePlaybackKey('private', 'video.mp4')).toBeNull();
    expect(resolvePlaybackKey('../private', 'video.mp4')).toBeNull();
    expect(resolvePlaybackKey('', 'video.mp4')).toBeNull();
  });

  it('refuses file types that are not part of the Shorts pipeline', () => {
    expect(resolvePlaybackKey(SHORT_ID, 'source.exe')).toBeNull();
    expect(resolvePlaybackKey(SHORT_ID, 'index.html')).toBeNull();
    expect(resolvePlaybackKey(SHORT_ID, 'video.mp4.html')).toBeNull();
  });
});

describe('isShortId', () => {
  it('accepts a uuid and rejects anything else', () => {
    expect(isShortId(SHORT_ID)).toBe(true);
    expect(isShortId('not-a-uuid')).toBe(false);
    expect(isShortId(null)).toBe(false);
    expect(isShortId(`${SHORT_ID}/../x`)).toBe(false);
  });
});

describe('key builders', () => {
  it('namespaces temp objects by page and upload, and final objects by short', () => {
    expect(tempKeyFor(OTHER_ID, SHORT_ID)).toBe(`shorts/temp/${OTHER_ID}/${SHORT_ID}/source`);
    expect(finalKeyFor(SHORT_ID)).toBe(`shorts/final/${SHORT_ID}/video.mp4`);
    expect(posterKeyFor(SHORT_ID)).toBe(`shorts/thumbnails/${SHORT_ID}/poster.webp`);
  });

  it('builds a poster key for every format the poster route can store', () => {
    // The round trip that matters: a key written by the poster handler must be one
    // resolvePlaybackKey can later map back. A mismatch means an uploaded poster that can
    // never be fetched.
    for (const type of ['image/webp', 'image/jpeg', 'image/png']) {
      const key = posterKeyFor(SHORT_ID, posterExtensionFor(type));
      const file = key.slice(key.lastIndexOf('/') + 1);
      expect(resolvePlaybackKey(SHORT_ID, file)).toBe(key);
    }
  });
});

// --- Poster format ------------------------------------------------------------------------
// Regression guard: requiring WebP meant NO Short posted from an iPhone ever got a poster.
// Safari ignores canvas.toBlob(..., 'image/webp') and returns a PNG, the route answered 415,
// and poster_path stayed null — which then stranded the Short in the discovery row.
describe('sniffPosterContentType', () => {
  const webpBytes = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
  ]);
  const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
  const pngBytes = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);

  it('accepts the three formats a browser can actually produce', () => {
    expect(sniffPosterContentType(webpBytes)).toBe('image/webp');
    expect(sniffPosterContentType(jpegBytes)).toBe('image/jpeg');
    expect(sniffPosterContentType(pngBytes)).toBe('image/png');
  });

  it('still rejects anything that is not one of them', () => {
    expect(sniffPosterContentType(new Uint8Array([0x00, 0x01, 0x02, 0x03]))).toBeNull();
    expect(sniffPosterContentType(new Uint8Array())).toBeNull();
    // An MP4 renamed as a poster: the bytes decide, never the request's Content-Type.
    expect(sniffPosterContentType(new Uint8Array([
      0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
    ]))).toBeNull();
    // A RIFF container that is not WebP (e.g. a WAV) must not pass as one.
    expect(sniffPosterContentType(new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00,
      0x57, 0x41, 0x56, 0x45, 0x00, 0x00, 0x00, 0x00,
    ]))).toBeNull();
    // HTML, the classic content-sniffing payload for an object served as an image.
    expect(sniffPosterContentType(new TextEncoder().encode('<html><script>'))).toBeNull();
  });
});

// The sniff says only what a poster claims to be. The image profile reads what it MEASURES:
// a few bytes of WebP can declare a canvas no browser should be asked to decode.
describe('judgePosterImage', () => {
  const ascii = (value: string) => Array.from(value, (c) => c.charCodeAt(0));
  const le24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];
  const be32 = (n: number) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  const webp = (w: number, h: number) => new Uint8Array([
    ...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii('VP8X'), 10, 0, 0, 0, 0, 0, 0, 0, ...le24(w - 1), ...le24(h - 1),
  ]);
  const png = (w: number, h: number) => new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...be32(13), ...ascii('IHDR'), ...be32(w), ...be32(h), 8, 2, 0, 0, 0,
  ]);

  it('accepts the frame of a delivery-profile video in either orientation, under its measured type', () => {
    expect(judgePosterImage(webp(720, 1280))).toEqual({ ok: true, contentType: 'image/webp' });
    expect(judgePosterImage(png(1280, 720))).toEqual({ ok: true, contentType: 'image/png' });
  });

  it('refuses a decompression bomb outright', () => {
    expect(judgePosterImage(webp(16383, 16383))).toEqual({ ok: false, reason: 'image_dimensions' });
    expect(judgePosterImage(png(30_000, 30_000))).toEqual({ ok: false, reason: 'image_dimensions' });
  });

  it('refuses what the profile would only keep after re-encoding — a poster is stored as sent or not at all', () => {
    expect(judgePosterImage(png(4000, 3000))).toEqual({ ok: false, reason: 'image_dimensions' });
  });

  it('refuses a signature with nothing readable behind it, and anything that is not a poster format', () => {
    expect(judgePosterImage(new Uint8Array([0xff, 0xd8, 0xff, ...ascii('<script>alert(1)</script>')])))
      .toEqual({ ok: false, reason: 'image_unreadable' });
    expect(judgePosterImage(new Uint8Array([...ascii('GIF89a'), 1, 0, 1, 0, 0, 0, 0, 0])))
      .toEqual({ ok: false, reason: 'poster_format' });
  });
});

// --- Playback tokens ---------------------------------------------------------------------
describe('playback tokens', () => {
  it('verifies a freshly minted token', async () => {
    const token = await mintPlaybackToken(SHORT_ID, env);
    expect(await verifyPlaybackToken(SHORT_ID, String(token.exp), token.sig, env)).toBe(true);
  });

  it('does not verify for a DIFFERENT short (tokens are scoped, not global)', async () => {
    const token = await mintPlaybackToken(SHORT_ID, env);
    expect(await verifyPlaybackToken(OTHER_ID, String(token.exp), token.sig, env)).toBe(false);
  });

  it('rejects an expired token', async () => {
    const token = await mintPlaybackToken(SHORT_ID, env, -60);
    expect(await verifyPlaybackToken(SHORT_ID, String(token.exp), token.sig, env)).toBe(false);
  });

  it('rejects a tampered expiry (the signature covers it)', async () => {
    const token = await mintPlaybackToken(SHORT_ID, env);
    const extended = String(token.exp + 86400);
    expect(await verifyPlaybackToken(SHORT_ID, extended, token.sig, env)).toBe(false);
  });

  it('rejects missing or malformed parameters', async () => {
    expect(await verifyPlaybackToken(SHORT_ID, null, null, env)).toBe(false);
    expect(await verifyPlaybackToken(SHORT_ID, 'abc', 'deadbeef', env)).toBe(false);
    expect(await verifyPlaybackToken(SHORT_ID, '9999999999', '', env)).toBe(false);
  });

  it('rejects a signature minted with a different secret', async () => {
    const token = await mintPlaybackToken(SHORT_ID, { SIGNING_SECRET: 'other' } as unknown as Env);
    expect(await verifyPlaybackToken(SHORT_ID, String(token.exp), token.sig, env)).toBe(false);
  });
});

// --- Poster validation --------------------------------------------------------------------
describe('isWebp', () => {
  const webp = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
  ]);

  it('accepts real WebP bytes', () => {
    expect(isWebp(webp)).toBe(true);
  });

  it('rejects a renamed PNG, an HTML payload and a truncated header', () => {
    expect(isWebp(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(false);
    expect(isWebp(new TextEncoder().encode('<script>alert(1)</script>'))).toBe(false);
    expect(isWebp(webp.slice(0, 8))).toBe(false);
  });
});

// --- MP4 probing: the zero-trust validation step -------------------------------------------
// Builds real ISO-BMFF box trees so the parser is exercised against actual bytes rather
// than a mock. Anything the parser cannot read must be REJECTED, never assumed valid.

function box(type: string, ...payloads: Uint8Array[]): Uint8Array {
  const body = payloads.reduce((total, part) => total + part.byteLength, 0);
  const out = new Uint8Array(8 + body);
  const view = new DataView(out.buffer);
  view.setUint32(0, 8 + body);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  let offset = 8;
  for (const part of payloads) { out.set(part, offset); offset += part.byteLength; }
  return out;
}

function u32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value);
  return out;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.byteLength; }
  return out;
}

/** mvhd v0: version/flags, ctime, mtime, timescale, duration, then the fixed tail. */
function mvhd(timescale: number, duration: number): Uint8Array {
  return box('mvhd', concat(
    u32(0), u32(0), u32(0), u32(timescale), u32(duration),
    new Uint8Array(80)
  ));
}

/** tkhd v0 with an identity matrix and the given display width/height (16.16 fixed point). */
function tkhd(width: number, height: number, rotated = false): Uint8Array {
  const head = concat(
    u32(0),        // version/flags
    u32(0), u32(0), // ctime, mtime
    u32(1),        // track id
    u32(0),        // reserved
    u32(0)         // duration
  );
  const middle = new Uint8Array(8 + 2 + 2 + 2 + 2); // reserved, layer, altgroup, volume, reserved
  // 3x3 matrix. Identity is a=1,b=0; a 90-degree rotation is a=0,b=1.
  const matrix = new Uint8Array(36);
  const matrixView = new DataView(matrix.buffer);
  matrixView.setInt32(0, rotated ? 0 : 65536);
  matrixView.setInt32(4, rotated ? 65536 : 0);
  matrixView.setInt32(32, 0x40000000);
  return box('tkhd', head, middle, matrix, u32(width * 65536), u32(height * 65536));
}

function videoTrack(width: number, height: number, opts: { rotated?: boolean; codec?: string } = {}): Uint8Array {
  const codec = opts.codec ?? 'avc1';
  const stsd = box('stsd', u32(0), u32(1), box(codec, new Uint8Array(70)));
  const stsz = box('stsz', u32(0), u32(0), u32(300));
  const stbl = box('stbl', stsd, stsz);
  const minf = box('minf', stbl);
  const mdhd = box('mdhd', concat(u32(0), u32(0), u32(0), u32(600), u32(6000), u32(0)));
  const mdia = box('mdia', mdhd, minf);
  return box('trak', tkhd(width, height, opts.rotated), mdia);
}

function audioOnlyTrack(): Uint8Array {
  const stsd = box('stsd', u32(0), u32(1), box('mp4a', new Uint8Array(28)));
  const stbl = box('stbl', stsd);
  const minf = box('minf', stbl);
  const mdia = box('mdia', box('mdhd', concat(u32(0), u32(0), u32(0), u32(600), u32(6000), u32(0))), minf);
  return box('trak', tkhd(0, 0), mdia);
}

// --- Fragmented (fMP4) builders -----------------------------------------------------------
// A file downloaded straight off an adaptive-streaming player is usually fragmented: the
// sample tables in `moov` are empty, both mvhd and mdhd carry a placeholder duration of 0,
// and the real timing lives in the `moof` headers spread through the file.

const FRAG_TIMESCALE = 12800;

/** A video trak shaped the way a fragmented file writes it: no samples, no duration. */
function fragmentedVideoTrack(width: number, height: number, trackId = 1): Uint8Array {
  const stsd = box('stsd', u32(0), u32(1), box('avc1', new Uint8Array(70)));
  const stsz = box('stsz', u32(0), u32(0), u32(0)); // sample_count 0 — the giveaway
  const stbl = box('stbl', stsd, stsz);
  const minf = box('minf', stbl);
  const mdhd = box('mdhd', concat(u32(0), u32(0), u32(0), u32(FRAG_TIMESCALE), u32(0), u32(0)));
  const mdia = box('mdia', mdhd, minf);
  const head = concat(u32(0), u32(0), u32(0), u32(trackId), u32(0), u32(0));
  const middle = new Uint8Array(16);
  const matrix = new Uint8Array(36);
  const matrixView = new DataView(matrix.buffer);
  matrixView.setInt32(0, 65536);
  matrixView.setInt32(32, 0x40000000);
  const tkhdBox = box('tkhd', head, middle, matrix, u32(width * 65536), u32(height * 65536));
  return box('trak', tkhdBox, mdia);
}

/** mvex/trex — the box whose presence marks the file as fragmented. */
function mvex(trackId: number, defaultSampleDuration: number): Uint8Array {
  const trex = box('trex', u32(0), u32(trackId), u32(1), u32(defaultSampleDuration), u32(0), u32(0));
  return box('mvex', trex);
}

function moofFragment(options: {
  trackId: number;
  sampleCount: number;
  perSampleDurations?: number[];
  tfhdDefaultDuration?: number;
}): Uint8Array {
  const { trackId, sampleCount, perSampleDurations, tfhdDefaultDuration } = options;

  const tfhd = tfhdDefaultDuration !== undefined
    ? box('tfhd', u32(0x000008), u32(trackId), u32(tfhdDefaultDuration))
    : box('tfhd', u32(0), u32(trackId));

  const trun = perSampleDurations
    ? box('trun', u32(0x000100), u32(sampleCount), ...perSampleDurations.map(u32))
    : box('trun', u32(0), u32(sampleCount));

  return box('moof', box('mfhd', u32(0), u32(1)), box('traf', tfhd, trun));
}

/** ftyp + moov(+mvex) followed by alternating moof/mdat fragment pairs. */
function buildFragmentedMp4(moovPayloads: Uint8Array[], fragments: Uint8Array[]): Uint8Array {
  const ftyp = box('ftyp', new TextEncoder().encode('isom'), u32(512), new TextEncoder().encode('isomavc1'));
  const moov = box('moov', ...moovPayloads);
  const pairs = fragments.flatMap((fragment) => [fragment, box('mdat', new Uint8Array(2048))]);
  return concat(ftyp, moov, ...pairs);
}

function buildMp4(moovPayloads: Uint8Array[], { moovAtEnd = false } = {}): Uint8Array {
  const ftyp = box('ftyp', new TextEncoder().encode('isom'), u32(512), new TextEncoder().encode('isomavc1'));
  const moov = box('moov', ...moovPayloads);
  // `mdat` stands in for the real media payload the parser must skip over by size.
  const mdat = box('mdat', new Uint8Array(4096));
  return moovAtEnd ? concat(ftyp, mdat, moov) : concat(ftyp, moov, mdat);
}

/** Minimal R2Bucket stand-in that serves byte ranges out of a buffer. */
function fakeEnv(bytes: Uint8Array): Env {
  return {
    MEDIA: {
      async get(_key: string, options?: { range?: { offset: number; length?: number } }) {
        const range = options?.range;
        const slice = range
          ? bytes.slice(range.offset, range.length ? range.offset + range.length : undefined)
          : bytes;
        return { arrayBuffer: async () => slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength) };
      },
    },
  } as unknown as Env;
}

describe('probeMp4', () => {
  it('reads duration and dimensions from a faststart MP4', async () => {
    const bytes = buildMp4([mvhd(600, 18000), videoTrack(720, 1280)]);
    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.media.durationSeconds).toBe(30);
    expect(result.media.width).toBe(720);
    expect(result.media.height).toBe(1280);
    expect(result.media.videoCodec).toBe('avc1');
    expect(result.media.hasVideo).toBe(true);
  });

  it('swaps width/height for a rotated portrait recording instead of reporting it landscape', async () => {
    // A phone shooting vertically stores a 1280x720 frame plus a 90-degree rotation.
    const bytes = buildMp4([mvhd(600, 12000), videoTrack(1280, 720, { rotated: true })]);
    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.media.width).toBe(720);
    expect(result.media.height).toBe(1280);
  });

  it('finds the moov box when it sits at the END of the file (non-faststart)', async () => {
    const bytes = buildMp4([mvhd(600, 9000), videoTrack(1080, 1920)], { moovAtEnd: true });
    // Force the tail path: claim a head window smaller than where moov actually is.
    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.media.durationSeconds).toBe(15);
    expect(result.media.height).toBe(1920);
  });

  it('rejects a file that is not an MP4 at all, whatever it was named', async () => {
    const notMp4 = new TextEncoder().encode('GIF89a....this is not a video, it is a script');
    const result = await probeMp4(fakeEnv(notMp4), 'k', notMp4.byteLength);
    expect(result).toEqual({ ok: false, reason: 'not_an_mp4' });
  });

  it('rejects an MP4 whose ftyp is real but whose metadata is unreadable', async () => {
    const ftypOnly = box('ftyp', new TextEncoder().encode('isom'), u32(512));
    const result = await probeMp4(fakeEnv(ftypOnly), 'k', ftypOnly.byteLength);
    expect(result).toEqual({ ok: false, reason: 'unreadable_metadata' });
  });

  it('rejects an audio-only file dressed up as a video', async () => {
    const bytes = buildMp4([mvhd(600, 6000), audioOnlyTrack()]);
    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('no_video_track');
  });

  it('rejects a video longer than the hard ceiling', async () => {
    const seconds = SHORTS_HARD_LIMITS.MAX_DURATION_SECONDS + 60;
    const bytes = buildMp4([mvhd(600, 600 * seconds), videoTrack(720, 1280)]);
    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('duration_out_of_range');
  });

  it('rejects a file with no usable duration anywhere, movie or track', async () => {
    const zeroDurationTrack = box('trak',
      tkhd(720, 1280),
      box('mdia',
        box('mdhd', concat(u32(0), u32(0), u32(0), u32(600), u32(0), u32(0))),
        box('minf', box('stbl',
          box('stsd', u32(0), u32(1), box('avc1', new Uint8Array(70))),
          box('stsz', u32(0), u32(0), u32(300))
        ))
      )
    );
    const bytes = buildMp4([mvhd(600, 0), zeroDurationTrack]);
    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(false);
  });

  it('falls back to the video track duration when the movie header duration is unset', async () => {
    // A progressive file whose mvhd.duration was left at 0 but whose track mdhd is
    // populated (6000/600 = 10s via videoTrack below). Distinct from the fragmented case
    // covered further down, where BOTH headers read 0.
    const bytes = buildMp4([mvhd(600, 0), videoTrack(720, 1280)]);
    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.media.durationSeconds).toBe(10);
    expect(result.media.width).toBe(720);
    expect(result.media.height).toBe(1280);
  });

  it('does not hang or throw on a truncated / corrupted box tree', async () => {
    const bytes = buildMp4([mvhd(600, 6000), videoTrack(720, 1280)]).slice(0, 40);
    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(false);
  });

  // --- Fragmented files -------------------------------------------------------------------
  // The shape a download off an adaptive-streaming player actually has. A browser plays
  // these fine and reports the right duration, so the parser must too rather than calling
  // a perfectly good video corrupted.

  it('sums the fragment durations when both mvhd and mdhd read zero', async () => {
    // 25 fps: 512 ticks per sample at a 12800 timescale = 0.04s. 750 samples = 30s,
    // split across 10 fragments of 75 samples each.
    const fragments = Array.from({ length: 10 }, () =>
      moofFragment({ trackId: 1, sampleCount: 75, perSampleDurations: Array(75).fill(512) })
    );
    const bytes = buildFragmentedMp4(
      [mvhd(1000, 0), fragmentedVideoTrack(720, 1280), mvex(1, 512)],
      fragments
    );

    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.media.durationSeconds).toBe(30);
    expect(result.media.width).toBe(720);
    expect(result.media.height).toBe(1280);
    expect(result.media.frameRate).toBe(25);
  });

  it('uses the trex default when a fragment omits per-sample durations', async () => {
    const fragments = Array.from({ length: 4 }, () =>
      moofFragment({ trackId: 1, sampleCount: 100 })
    );
    const bytes = buildFragmentedMp4(
      [mvhd(1000, 0), fragmentedVideoTrack(720, 1280), mvex(1, 512)],
      fragments
    );

    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 400 samples * 512 ticks / 12800 = 16s
    expect(result.media.durationSeconds).toBe(16);
  });

  it("prefers a fragment's own default duration over the movie-wide one", async () => {
    const fragments = [moofFragment({ trackId: 1, sampleCount: 50, tfhdDefaultDuration: 1280 })];
    const bytes = buildFragmentedMp4(
      [mvhd(1000, 0), fragmentedVideoTrack(720, 1280), mvex(1, 512)],
      fragments
    );

    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 50 * 1280 / 12800 = 5s, not the 2s the trex default would have given.
    expect(result.media.durationSeconds).toBe(5);
  });

  it('ignores fragments belonging to another track rather than counting them as video', async () => {
    // Audio fragments (track 2) must not inflate the video track's duration.
    const fragments = [
      moofFragment({ trackId: 2, sampleCount: 400, perSampleDurations: Array(400).fill(512) }),
      moofFragment({ trackId: 1, sampleCount: 250, perSampleDurations: Array(250).fill(512) }),
    ];
    const bytes = buildFragmentedMp4(
      [mvhd(1000, 0), fragmentedVideoTrack(720, 1280), mvex(1, 512)],
      fragments
    );

    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // Only track 1's 250 samples count: 250 * 512 / 12800 = 10s.
    expect(result.media.durationSeconds).toBe(10);
  });

  it('rejects a fragmented file whose video track has no fragments at all', async () => {
    const fragments = [moofFragment({ trackId: 2, sampleCount: 100, perSampleDurations: Array(100).fill(512) })];
    const bytes = buildFragmentedMp4(
      [mvhd(1000, 0), fragmentedVideoTrack(720, 1280), mvex(1, 512)],
      fragments
    );

    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('unreadable_metadata');
  });

  it('rejects a fragmented video that exceeds the duration ceiling once summed', async () => {
    // Each fragment alone is short; only the total is over the limit, so a parser that
    // gave up and took a partial sum would wrongly let this through.
    const samplesPerFragment = 250;
    const seconds = SHORTS_HARD_LIMITS.MAX_DURATION_SECONDS + 60;
    const fragmentCount = Math.ceil((seconds * 25) / samplesPerFragment);
    const fragments = Array.from({ length: fragmentCount }, () =>
      moofFragment({ trackId: 1, sampleCount: samplesPerFragment })
    );
    const bytes = buildFragmentedMp4(
      [mvhd(1000, 0), fragmentedVideoTrack(720, 1280), mvex(1, 512)],
      fragments
    );

    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('duration_out_of_range');
  });

  it('does not spin on a box that declares zero progress', async () => {
    // A size-0 box means "to end of file"; a hand-rolled tree of them must still terminate.
    const ftyp = box('ftyp', new TextEncoder().encode('isom'), u32(512));
    const evil = new Uint8Array(64);
    new DataView(evil.buffer).setUint32(0, 0);
    const bytes = concat(ftyp, evil);
    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(false);
  });
});

describe('delivery profile — measured, never declared', () => {
  const media = (patch: Partial<ProbedMedia> = {}): ProbedMedia => ({
    durationSeconds: 30, width: 720, height: 1280, frameRate: 30,
    videoCodec: 'avc1', audioCodec: 'mp4a', hasVideo: true,
    fragmented: false, fastStart: true, ...patch,
  });
  // 30 s at 2 Mbps — what the app's own compressor produces.
  const HONEST_BYTES = (2_000_000 / 8) * 30;

  it('probeMp4 reports a moov-first file as fast-start', async () => {
    const bytes = buildMp4([mvhd(600, 18000), videoTrack(720, 1280)]);
    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok && result.media.fastStart).toBe(true);
    expect(result.ok && result.media.fragmented).toBe(false);
  });

  it('probeMp4 reports a moov-at-end file as NOT fast-start', async () => {
    const bytes = buildMp4([mvhd(600, 18000), videoTrack(720, 1280)], { moovAtEnd: true });
    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(true);
    expect(result.ok && result.media.fastStart).toBe(false);
  });

  it('accepts what the compressor produces', () => {
    expect(checkDeliveryProfile(media(), HONEST_BYTES)).toBeNull();
    // Landscape and silent clips are legitimate too.
    expect(checkDeliveryProfile(media({ width: 1280, height: 720, audioCodec: null }), HONEST_BYTES)).toBeNull();
  });

  it('rejects a heavy upload a modified client sent uncompressed', () => {
    // 15 Mbps for 30 s: the 70 MB files that used to be served as-is.
    expect(checkDeliveryProfile(media(), (15_000_000 / 8) * 30)).toBe('delivery_bitrate');
    // Just over the ceiling is still over the ceiling.
    const over = ((SHORTS_DELIVERY_PROFILE.MAX_AVERAGE_BITRATE + 50_000) / 8) * 30;
    expect(checkDeliveryProfile(media(), over)).toBe('delivery_bitrate');
  });

  it('cannot be talked out of the bitrate limit by a lying duration of zero', () => {
    expect(checkDeliveryProfile(media({ durationSeconds: 0 }), HONEST_BYTES)).toBe('delivery_bitrate');
  });

  it('rejects 1080p even at a modest bitrate', () => {
    expect(checkDeliveryProfile(media({ width: 1080, height: 1920 }), HONEST_BYTES)).toBe('delivery_dimensions');
    expect(checkDeliveryProfile(media({ width: 1920, height: 1080 }), HONEST_BYTES)).toBe('delivery_dimensions');
  });

  it('rejects fragmented and slow-start containers', () => {
    expect(checkDeliveryProfile(media({ fragmented: true }), HONEST_BYTES)).toBe('delivery_fragmented');
    expect(checkDeliveryProfile(media({ fastStart: false }), HONEST_BYTES)).toBe('delivery_not_faststart');
  });

  it('rejects any codec a phone might not decode', () => {
    expect(checkDeliveryProfile(media({ videoCodec: 'hvc1' }), HONEST_BYTES)).toBe('delivery_codec');
    expect(checkDeliveryProfile(media({ videoCodec: null }), HONEST_BYTES)).toBe('delivery_codec');
    expect(checkDeliveryProfile(media({ audioCodec: 'Opus' }), HONEST_BYTES)).toBe('delivery_codec');
  });

  it('rejects 60 fps', () => {
    expect(checkDeliveryProfile(media({ frameRate: 60 }), HONEST_BYTES)).toBe('delivery_frame_rate');
  });

  it('does not judge a tiny clip by bitrate', () => {
    // A 2-second 900 KB clip is 3.6 Mbps on paper and costs nobody anything.
    expect(checkDeliveryProfile(media({ durationSeconds: 2 }), 900 * 1024)).toBeNull();
  });
});

describe('probeMp4 — long videos', () => {
  it('reads an index larger than the head window instead of parsing it truncated', async () => {
    // A fast-start file whose moov is ~700 KB: the video track sits BEHIND 600 KB of other
    // index data, past the 512 KB head window. Parsing only the window used to miss it.
    const padding = box('free', new Uint8Array(600 * 1024));
    const bytes = buildMp4([mvhd(600, 600 * 1500), padding, videoTrack(720, 1280)]);
    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength, 1800);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.media.durationSeconds).toBe(1500);
    expect(result.media.width).toBe(720);
    expect(result.media.fastStart).toBe(true);
  });

  it('applies the caller\'s duration ceiling, not only the Shorts one', async () => {
    const bytes = buildMp4([mvhd(600, 600 * 1500), videoTrack(720, 1280)]);
    // 25 minutes: over the 15-minute default, inside a 30-minute caller's limit.
    expect((await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength)).ok).toBe(false);
    expect((await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength, 1800)).ok).toBe(true);
    expect((await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength, 1200)).ok).toBe(false);
  });
});

// --- Hostile box trees -------------------------------------------------------------------
// The probe reads fields at the offsets the format defines, in bytes the uploader chose. A box
// shorter than its own layout must come back as a refusal — which is what makes the upload
// routes delete the object and abort the session — and never as a thrown error (a 500 that
// skipped that cleanup and left the unmeasured object in the bucket).
describe('probeMp4 — truncated and oversized boxes', () => {
  /** fakeEnv, recording the length of every ranged read. */
  function recordingEnv(bytes: Uint8Array) {
    const lengths: number[] = [];
    const env = {
      MEDIA: {
        async get(_key: string, options?: { range?: { offset: number; length?: number } }) {
          const range = options?.range;
          if (range?.length) lengths.push(range.length);
          const slice = range ? bytes.slice(range.offset, range.length ? range.offset + range.length : undefined) : bytes;
          return { arrayBuffer: async () => slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength) };
        },
      },
    } as unknown as Env;
    return { env, lengths };
  }

  it('refuses a movie header cut off at the end of the file instead of throwing', async () => {
    // A 12-byte mvhd as the file's last box: its timescale and duration lie past the last byte.
    const ftyp = box('ftyp', new TextEncoder().encode('isom'), u32(512));
    const bytes = concat(ftyp, box('moov', videoTrack(720, 1280), box('mvhd', u32(0))));
    await expect(probeMp4(fakeEnv(bytes), 'k', bytes.byteLength)).resolves.toEqual({ ok: false, reason: 'unreadable_metadata' });
  });

  it('refuses a track header cut off at the end of the file instead of throwing', async () => {
    const ftyp = box('ftyp', new TextEncoder().encode('isom'), u32(512));
    const bytes = concat(ftyp, box('moov', mvhd(600, 6000), box('trak', box('tkhd', u32(0), u32(0), u32(0)))));
    await expect(probeMp4(fakeEnv(bytes), 'k', bytes.byteLength)).resolves.toEqual({ ok: false, reason: 'unreadable_metadata' });
  });

  it('refuses a fragment whose run header is cut off at the end of the file instead of throwing', async () => {
    // A trun carrying only its version/flags: the sample count lies past the last byte.
    const moof = box('moof', box('mfhd', u32(0), u32(1)), box('traf', box('tfhd', u32(0), u32(1)), box('trun', u32(0))));
    const ftyp = box('ftyp', new TextEncoder().encode('isom'), u32(512), new TextEncoder().encode('isomavc1'));
    const bytes = concat(ftyp, box('moov', mvhd(1000, 0), fragmentedVideoTrack(720, 1280), mvex(1, 512)), moof);
    await expect(probeMp4(fakeEnv(bytes), 'k', bytes.byteLength)).resolves.toEqual({ ok: false, reason: 'unreadable_metadata' });
  });

  it('never reads a fragment header that claims to be larger than any real one', async () => {
    // A small, valid moof whose header claims 100 MB: reading "the whole fragment" would have
    // buffered that much out of R2.
    const moof = moofFragment({ trackId: 1, sampleCount: 75 });
    new DataView(moof.buffer).setUint32(0, 100 * 1024 * 1024);
    const bytes = buildFragmentedMp4([mvhd(1000, 0), fragmentedVideoTrack(720, 1280), mvex(1, 512)], []);
    const hostile = concat(bytes, moof, box('mdat', new Uint8Array(2048)));
    const { env, lengths } = recordingEnv(hostile);
    const result = await probeMp4(env, 'k', hostile.byteLength);
    expect(result).toEqual({ ok: false, reason: 'unreadable_metadata' });
    expect(Math.max(...lengths)).toBeLessThanOrEqual(1024 * 1024);
  });

  it('still reads a fragment header larger than the probe window when it is a real size', async () => {
    // 3000 per-sample durations (12 KB of sample table) — past the 8 KB window, far under the cap.
    const fragments = [moofFragment({ trackId: 1, sampleCount: 3000, perSampleDurations: Array(3000).fill(512) })];
    const bytes = buildFragmentedMp4([mvhd(1000, 0), fragmentedVideoTrack(720, 1280), mvex(1, 512)], fragments);
    const result = await probeMp4(fakeEnv(bytes), 'k', bytes.byteLength);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 3000 * 512 / 12800 = 120 s.
    expect(result.media.durationSeconds).toBe(120);
  });
});
