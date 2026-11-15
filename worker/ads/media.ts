/**
 * Advertiser image inspection and metadata stripping.
 *
 * Nothing the browser says about a file is trusted: the type comes from the magic bytes, the
 * dimensions from the image's own headers, and the size from the bytes that actually arrived.
 * Only static JPEG, PNG and WebP are accepted — no SVG (script-capable), no GIF/APNG/animated
 * WebP (motion is a Phase 5 video concern), no HEIC.
 *
 * Metadata is removed before the object is stored: EXIF (camera, serial numbers, GPS
 * location), XMP, comments and text chunks. Advertiser uploads are frequently phone photos of
 * a storefront or an office, and their location should not ship to every viewer of the ad.
 * Stripping is done by rewriting the container (dropping segments/chunks), not by re-encoding,
 * so pixels are untouched and no image library or paid image service is needed.
 */

export type AdImageType = "image/jpeg" | "image/png" | "image/webp";

export interface InspectedImage {
  type: AdImageType;
  extension: "jpg" | "png" | "webp";
  width: number;
  height: number;
  /** The stored bytes: the original with metadata removed. */
  bytes: Uint8Array;
}

export const AD_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const MIN_SIDE = 200;
const MAX_SIDE = 8000;
const MAX_PIXELS = 40_000_000;
// 9:16 (0.5625) through 1.91:1, with a little slack either side.
const MIN_ASPECT = 0.5;
const MAX_ASPECT = 2.0;

export class AdImageError extends Error {}

function u16be(b: Uint8Array, o: number): number { return (b[o] << 8) | b[o + 1]; }
function u32be(b: Uint8Array, o: number): number { return ((b[o] << 24) >>> 0) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3]; }
function u32le(b: Uint8Array, o: number): number { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
function u24le(b: Uint8Array, o: number): number { return b[o] | (b[o + 1] << 8) | (b[o + 2] << 16); }
function ascii(b: Uint8Array, o: number, n: number): string { return String.fromCharCode(...b.subarray(o, o + n)); }

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) { out.set(p, offset); offset += p.length; }
  return out;
}

export function sniffImageType(bytes: Uint8Array): AdImageType | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && u32be(bytes, 0) === 0x89504e47 && u32be(bytes, 4) === 0x0d0a1a0a) return "image/png";
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return "image/webp";
  return null;
}

// ── JPEG ──────────────────────────────────────────────────────────────────────────────
// Keep APP0 (JFIF), APP2 (ICC colour profile) and APP14 (Adobe colour transform); drop every
// other APPn (APP1 = EXIF/XMP) and COM. Everything from SOS on is image data, copied verbatim
// up to the last EOI — bytes appended after the image (polyglot payloads) are discarded.
const JPEG_KEEP_APP = new Set([0xe0, 0xe2, 0xee]);
const JPEG_SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function processJpeg(b: Uint8Array): { width: number; height: number; bytes: Uint8Array } {
  const out: Uint8Array[] = [b.subarray(0, 2)];
  let offset = 2;
  let width = 0;
  let height = 0;
  while (offset < b.length) {
    if (b[offset] !== 0xff) throw new AdImageError("Corrupt JPEG.");
    let marker = b[offset + 1];
    while (marker === 0xff && offset + 2 < b.length) { offset += 1; marker = b[offset + 1]; }
    if (marker === 0xd8 || marker === undefined) throw new AdImageError("Corrupt JPEG.");
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { out.push(b.subarray(offset, offset + 2)); offset += 2; continue; }
    if (marker === 0xd9) throw new AdImageError("JPEG has no image data.");
    if (offset + 4 > b.length) throw new AdImageError("Corrupt JPEG.");
    const length = u16be(b, offset + 2);
    const end = offset + 2 + length;
    if (length < 2 || end > b.length) throw new AdImageError("Corrupt JPEG.");
    if (JPEG_SOF.has(marker)) {
      if (length < 7) throw new AdImageError("Corrupt JPEG.");
      height = u16be(b, offset + 5);
      width = u16be(b, offset + 7);
    }
    if (marker === 0xda) {
      // Start of scan: the rest is entropy-coded data. Cut after the last EOI.
      let eoi = -1;
      for (let i = b.length - 2; i >= end; i -= 1) {
        if (b[i] === 0xff && b[i + 1] === 0xd9) { eoi = i; break; }
      }
      if (eoi < 0) throw new AdImageError("Truncated JPEG.");
      out.push(b.subarray(offset, eoi + 2));
      if (!width || !height) throw new AdImageError("JPEG has no dimensions.");
      return { width, height, bytes: concat(out) };
    }
    const isApp = marker >= 0xe0 && marker <= 0xef;
    if ((isApp && !JPEG_KEEP_APP.has(marker)) || marker === 0xfe) {
      // dropped: EXIF / XMP / other APPn / comment
    } else {
      out.push(b.subarray(offset, end));
    }
    offset = end;
  }
  throw new AdImageError("Truncated JPEG.");
}

// ── PNG ───────────────────────────────────────────────────────────────────────────────
const PNG_DROP = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);

function processPng(b: Uint8Array): { width: number; height: number; bytes: Uint8Array } {
  const out: Uint8Array[] = [b.subarray(0, 8)];
  let offset = 8;
  let width = 0;
  let height = 0;
  let sawEnd = false;
  let first = true;
  while (offset + 12 <= b.length) {
    const length = u32be(b, offset);
    const type = ascii(b, offset + 4, 4);
    const end = offset + 12 + length;
    if (end > b.length || !/^[A-Za-z]{4}$/.test(type)) throw new AdImageError("Corrupt PNG.");
    if (first) {
      if (type !== "IHDR" || length !== 13) throw new AdImageError("Corrupt PNG.");
      width = u32be(b, offset + 8);
      height = u32be(b, offset + 12);
      first = false;
    }
    if (type === "acTL") throw new AdImageError("Animated images are not supported.");
    if (!PNG_DROP.has(type)) out.push(b.subarray(offset, end));
    offset = end;
    if (type === "IEND") { sawEnd = true; break; }
  }
  if (!sawEnd) throw new AdImageError("Truncated PNG.");
  return { width, height, bytes: concat(out) };
}

// ── WebP ──────────────────────────────────────────────────────────────────────────────
function processWebp(b: Uint8Array): { width: number; height: number; bytes: Uint8Array } {
  const riffSize = u32le(b, 4);
  if (riffSize + 8 > b.length || riffSize < 12) throw new AdImageError("Corrupt WebP.");
  const limit = riffSize + 8;
  const chunks: Uint8Array[] = [];
  let offset = 12;
  let width = 0;
  let height = 0;
  let vp8xIndex = -1;
  while (offset + 8 <= limit) {
    const fourcc = ascii(b, offset, 4);
    const size = u32le(b, offset + 4);
    const padded = size + (size & 1);
    const end = offset + 8 + padded;
    if (end > limit) throw new AdImageError("Corrupt WebP.");
    const data = b.subarray(offset + 8, offset + 8 + size);
    if (fourcc === "ANIM" || fourcc === "ANMF") throw new AdImageError("Animated images are not supported.");
    if (fourcc === "VP8X") {
      if (size < 10) throw new AdImageError("Corrupt WebP.");
      if (data[0] & 0x02) throw new AdImageError("Animated images are not supported.");
      width = u24le(data, 4) + 1;
      height = u24le(data, 7) + 1;
    } else if (fourcc === "VP8 " && !width) {
      if (size < 10 || data[3] !== 0x9d || data[4] !== 0x01 || data[5] !== 0x2a) throw new AdImageError("Corrupt WebP.");
      width = (data[6] | (data[7] << 8)) & 0x3fff;
      height = (data[8] | (data[9] << 8)) & 0x3fff;
    } else if (fourcc === "VP8L" && !width) {
      if (size < 5 || data[0] !== 0x2f) throw new AdImageError("Corrupt WebP.");
      const bits = u32le(data, 1);
      width = (bits & 0x3fff) + 1;
      height = ((bits >> 14) & 0x3fff) + 1;
    }
    if (fourcc !== "EXIF" && fourcc !== "XMP ") {
      if (fourcc === "VP8X") vp8xIndex = chunks.length;
      chunks.push(b.slice(offset, end));
    }
    offset = end;
  }
  if (vp8xIndex >= 0) {
    // Clear the EXIF (0x08) and XMP (0x04) presence flags for the chunks just removed.
    chunks[vp8xIndex][8] &= ~0x0c;
  }
  const body = concat(chunks);
  const header = new Uint8Array(12);
  header.set(b.subarray(0, 4), 0);
  const newSize = body.length + 4;
  header[4] = newSize & 0xff; header[5] = (newSize >> 8) & 0xff; header[6] = (newSize >> 16) & 0xff; header[7] = (newSize >>> 24) & 0xff;
  header.set(b.subarray(8, 12), 8);
  return { width, height, bytes: concat([header, body]) };
}

export function inspectAdImage(input: Uint8Array): InspectedImage {
  if (input.length === 0) throw new AdImageError("Empty file.");
  if (input.length > AD_IMAGE_MAX_BYTES) throw new AdImageError("Images must be 5 MB or smaller.");
  const type = sniffImageType(input);
  if (!type) throw new AdImageError("Use a JPEG, PNG or WebP image.");
  let result: { width: number; height: number; bytes: Uint8Array };
  try {
    result = type === "image/jpeg" ? processJpeg(input) : type === "image/png" ? processPng(input) : processWebp(input);
  } catch (error) {
    if (error instanceof AdImageError) throw error;
    throw new AdImageError("The image could not be read.");
  }
  const { width, height } = result;
  if (width < MIN_SIDE || height < MIN_SIDE) throw new AdImageError(`Images must be at least ${MIN_SIDE}×${MIN_SIDE} pixels.`);
  if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) throw new AdImageError("The image is too large in pixels.");
  const aspect = width / height;
  if (aspect < MIN_ASPECT || aspect > MAX_ASPECT) throw new AdImageError("Use an aspect ratio between 9:16 and 1.91:1.");
  return {
    type,
    extension: type === "image/jpeg" ? "jpg" : type === "image/png" ? "png" : "webp",
    width,
    height,
    bytes: result.bytes,
  };
}

// ── Video (HIMMIH Ads video creatives) ────────────────────────────────────────────────────
// The container, codec, size, frame rate and bitrate of an advertiser's video are judged by the
// same delivery profile as every other video on the platform (`checkDeliveryProfile` in
// worker/shorts.ts, read from the bytes by `probeMp4`). What is specific to ads lives here: the
// ceilings, and taking the uploader's metadata out before anyone downloads the file.

/** Byte ceiling for an advertiser's video; the Manager compresses to fit (prepareVideoForDelivery). */
export const AD_VIDEO_MAX_BYTES = 30 * 1024 * 1024;
/**
 * Same ceiling as platform Shorts (`SHORTS_FORMAT.maxDurationSeconds` / `shorts_settings`).
 * Matches `creative.video_max_seconds`; the database re-checks against the setting.
 */
export const AD_VIDEO_MAX_SECONDS = 180;
/** 9:16 through 16:9, with a little slack either side for encoder padding. */
export const AD_VIDEO_MIN_ASPECT = 0.55;
export const AD_VIDEO_MAX_ASPECT = 1.8;

export class AdVideoError extends Error {}

/** An MP4/QuickTime container by its own bytes (`ftyp` box first), whatever the request says. */
export function isMp4Container(bytes: Uint8Array): boolean {
  return bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp";
}

/** Boxes that may carry the uploader's metadata (location, device, software, names). */
const MP4_METADATA_BOXES = new Set(["udta", "meta"]);
/** Containers whose children are searched for those boxes. */
const MP4_CONTAINERS = new Set(["moov", "trak", "mdia", "minf"]);

/**
 * Takes the uploader's metadata out of an MP4 — camera model, software, the location a phone
 * records in `udta/©xyz` — by renaming every `udta`/`meta` box (top level, in `moov`, in each
 * track) to `free`. Box sizes and every offset stay exactly as they were, so the sample tables
 * still point at the right bytes and the file still starts playing before it has fully arrived;
 * a player skips `free` boxes by definition. Works IN PLACE and returns the same array: a video
 * is up to 30 MB, and a second copy of it is memory a Worker cannot spare (128 MB in all).
 */
export function stripMp4Metadata(bytes: Uint8Array): Uint8Array {
  const free = [0x66, 0x72, 0x65, 0x65]; // "free"
  const walk = (start: number, end: number, depth: number) => {
    let offset = start;
    while (offset + 8 <= end) {
      let size = u32be(bytes, offset);
      const type = ascii(bytes, offset + 4, 4);
      let header = 8;
      if (size === 1) {
        if (offset + 16 > end) return;
        const high = u32be(bytes, offset + 8);
        const low = u32be(bytes, offset + 12);
        size = high * 0x1_0000_0000 + low;
        header = 16;
      } else if (size === 0) {
        size = end - offset;
      }
      if (size < header || offset + size > end) return; // a malformed box: leave the rest as it is
      if (MP4_METADATA_BOXES.has(type)) bytes.set(free, offset + 4);
      else if (MP4_CONTAINERS.has(type) && depth < 4) walk(offset + header, offset + size, depth + 1);
      offset += size;
    }
  };
  walk(0, bytes.length, 0);
  return bytes;
}

/** The ads rules on a probed video: length and shape. The delivery profile is checked separately. */
export function checkAdVideoShape(width: number, height: number, durationSeconds: number): void {
  if (!(durationSeconds > 0) || durationSeconds > AD_VIDEO_MAX_SECONDS) {
    throw new AdVideoError(`Videos must be ${AD_VIDEO_MAX_SECONDS} seconds or shorter.`);
  }
  if (!(width > 0) || !(height > 0)) throw new AdVideoError("The video could not be read.");
  const aspect = width / height;
  if (aspect < AD_VIDEO_MIN_ASPECT || aspect > AD_VIDEO_MAX_ASPECT) {
    throw new AdVideoError("Use a video between 9:16 and 16:9.");
  }
}
