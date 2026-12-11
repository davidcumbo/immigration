/**
 * Image uploads — what an image must measure before it is stored, decided from its bytes.
 *
 * The browser compresses every image before it uploads (src/lib/imageCompression.ts), but
 * that is a courtesy to the uploader's data plan and proves nothing: the request can come
 * from a modified client, a stale cached bundle or a script. Until this module the generic
 * upload route accepted any image up to 25 MB at any dimensions, checking only that the
 * first bytes matched the declared type — so a 12-megapixel camera photo was served as an
 * avatar, and anyone could park 25 MB objects in a public bucket.
 *
 * So the control is here. The format and the pixel dimensions are read out of the file
 * itself — never the declared MIME type, the file name or any field of the request — and
 * `judgeImage` returns one of three verdicts:
 *
 *   accept     inside the profile; stored exactly as sent.
 *   normalize  a real image, but too large in pixels or bytes (or in a format browsers do
 *              not all display): re-encoded SERVER-SIDE to the profile before it is stored.
 *              What is kept is always the server's output, never the client's oversized
 *              original.
 *   reject     not an image we can read, or beyond the hard ceilings below — a file whose
 *              claimed dimensions alone make it a decompression bomb is refused outright
 *              rather than handed to a decoder.
 *
 * Everything here is pure, so each boundary is unit-tested without a bucket or a binding.
 */

export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'gif' | 'heif';

export interface MeasuredImage {
  format: ImageFormat;
  /** 0 when the container was recognised but its dimensions are not parsed here (HEIF/AVIF). */
  width: number;
  height: number;
}

export interface ImageProfile {
  /** Longest side, in pixels, that is stored without re-encoding. */
  maxSide: number;
  maxBytes: number;
  /** What an out-of-profile image is re-encoded to. */
  normalize: { side: number; quality: number };
}

/**
 * The ceilings sit a little above the browser's own targets (IMAGE_UPLOAD_TARGETS in
 * src/lib/imageCompression.ts), so what an honest client produces is always accepted as-is
 * and server-side re-encoding stays the exception.
 */
export const IMAGE_PROFILES = {
  /** Everything shown in the product: avatars, posts, chat, stories, listings. */
  standard: { maxSide: 2048, maxBytes: 2 * 1024 * 1024, normalize: { side: 1600, quality: 80 } },
  /** Private uploads — scanned documents, where small print has to stay legible. */
  document: { maxSide: 2560, maxBytes: 4 * 1024 * 1024, normalize: { side: 2400, quality: 85 } },
} as const satisfies Record<string, ImageProfile>;

export const IMAGE_HARD_LIMITS = {
  /** Above this the upload is refused before anything looks inside it. */
  MAX_INPUT_BYTES: 15 * 1024 * 1024,
  /** No real photograph approaches these; a file claiming them is an attack on the decoder. */
  MAX_SIDE: 12_000,
  MAX_PIXELS: 60_000_000,
  /** Animated GIFs cannot be compressed in the browser, so they get their own small budget. */
  GIF_MAX_BYTES: 6 * 1024 * 1024,
  GIF_MAX_SIDE: 1280,
} as const;

const u16be = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u16le = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u24le = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
const u32be = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));

function measureJpeg(b: Uint8Array): MeasuredImage | null {
  // Walk the marker segments to the frame header. EXIF and ICC blocks routinely put tens of
  // kilobytes in front of it, which is why this needs the file and not just its first bytes.
  let o = 2;
  // Bounded: a crafted file made of thousands of empty segments must not spin here.
  for (let guard = 0; guard < 2048 && o + 4 <= b.length; guard++) {
    if (b[o] !== 0xff) return null;
    let marker = b[o + 1];
    // Fill bytes before a marker are legal.
    while (marker === 0xff && o + 2 < b.length) { o++; marker = b[o + 1]; }
    o += 2;
    // Standalone markers carry no length.
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (marker === 0xd9 || marker === 0xda) return null; // image data reached with no frame header
    if (o + 2 > b.length) return null;
    const length = u16be(b, o);
    if (length < 2) return null;
    const isFrameHeader = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrameHeader) {
      if (o + 7 > b.length) return null;
      return { format: 'jpeg', height: u16be(b, o + 3), width: u16be(b, o + 5) };
    }
    o += length;
  }
  return null;
}

function measureWebp(b: Uint8Array): MeasuredImage | null {
  if (b.length < 30) return null;
  const chunk = ascii(b, 12, 4);
  if (chunk === 'VP8X') {
    return { format: 'webp', width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
  }
  if (chunk === 'VP8L') {
    if (b[20] !== 0x2f) return null;
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
    return { format: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8 ') {
    // Frame tag (3 bytes) then the start code 9d 01 2a.
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return null;
    return { format: 'webp', width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
  }
  return null;
}

export const HEIF_BRANDS = new Set(['avif', 'avis', 'heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1']);

/** True when the first 12 bytes look like a HEIF/HEIC/AVIF ftyp box (any brand we accept). */
export function isHeifContainerHeader(bytes: Uint8Array): boolean {
  return bytes.length >= 12
    && ascii(bytes, 4, 4) === 'ftyp'
    && HEIF_BRANDS.has(ascii(bytes, 8, 4));
}

/**
 * Identifies an image from its own bytes and reads its pixel dimensions.
 *
 * Returns null for anything that is not one of the formats below, or that claims to be one
 * and does not parse — which is what stops a file with an image's first few bytes and
 * something else behind them.
 */
export function measureImage(bytes: Uint8Array): MeasuredImage | null {
  if (bytes.length < 12) return null;
  let measured: MeasuredImage | null = null;

  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    measured = measureJpeg(bytes);
  } else if (u32be(bytes, 0) === 0x89504e47 && u32be(bytes, 4) === 0x0d0a1a0a) {
    // The first chunk of a PNG is always IHDR, and it starts with the dimensions.
    if (bytes.length >= 24 && ascii(bytes, 12, 4) === 'IHDR') {
      measured = { format: 'png', width: u32be(bytes, 16), height: u32be(bytes, 20) };
    }
  } else if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    measured = measureWebp(bytes);
  } else if (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a') {
    measured = { format: 'gif', width: u16le(bytes, 6), height: u16le(bytes, 8) };
  } else if (ascii(bytes, 4, 4) === 'ftyp' && HEIF_BRANDS.has(ascii(bytes, 8, 4))) {
    // Recognised, dimensions deliberately not parsed: these are always re-encoded, because
    // HEIC does not display in Chrome or on Android at all.
    return { format: 'heif', width: 0, height: 0 };
  }

  if (!measured) return null;
  if (!(measured.width > 0) || !(measured.height > 0)) return null;
  return measured;
}

export type ImageVerdict =
  | { action: 'accept' }
  | { action: 'normalize' }
  | { action: 'reject'; reason: 'image_unreadable' | 'image_too_large' | 'image_dimensions' };

export function judgeImage(
  measured: MeasuredImage | null, sizeBytes: number, profile: ImageProfile,
): ImageVerdict {
  if (sizeBytes > IMAGE_HARD_LIMITS.MAX_INPUT_BYTES) return { action: 'reject', reason: 'image_too_large' };
  if (!measured) return { action: 'reject', reason: 'image_unreadable' };
  if (measured.format === 'heif') return { action: 'normalize' };

  const longest = Math.max(measured.width, measured.height);
  if (longest > IMAGE_HARD_LIMITS.MAX_SIDE || measured.width * measured.height > IMAGE_HARD_LIMITS.MAX_PIXELS) {
    return { action: 'reject', reason: 'image_dimensions' };
  }

  if (measured.format === 'gif') {
    return sizeBytes <= IMAGE_HARD_LIMITS.GIF_MAX_BYTES && longest <= IMAGE_HARD_LIMITS.GIF_MAX_SIDE
      ? { action: 'accept' }
      : { action: 'normalize' };
  }
  return longest <= profile.maxSide && sizeBytes <= profile.maxBytes
    ? { action: 'accept' }
    : { action: 'normalize' };
}

const CONTENT_TYPES: Record<Exclude<ImageFormat, 'heif'>, { contentType: string; extension: string }> = {
  jpeg: { contentType: 'image/jpeg', extension: 'jpg' },
  png: { contentType: 'image/png', extension: 'png' },
  webp: { contentType: 'image/webp', extension: 'webp' },
  gif: { contentType: 'image/gif', extension: 'gif' },
};

/** The Content-Type and extension an image is STORED under — from the measured format only. */
export function storedImageType(format: ImageFormat): { contentType: string; extension: string } | null {
  return format === 'heif' ? null : CONTENT_TYPES[format];
}

/** The slice of the Cloudflare Images binding this module uses. */
export interface ImagesBinding {
  input(stream: ReadableStream<Uint8Array>): {
    transform(options: { width: number; height: number; fit: 'scale-down' }): {
      output(options: { format: 'image/webp' | 'image/avif'; quality: number }): Promise<{ response(): Response }>;
    };
  };
}

/**
 * Re-encodes an out-of-profile image on the server. Returns null when it cannot — no
 * binding, a decoder error, or an output that is itself not a readable in-profile image —
 * and the caller then REFUSES the upload. There is no path on which the oversized original
 * is stored as a fallback.
 */
export async function normalizeImage(
  images: ImagesBinding | undefined, bytes: Uint8Array, profile: ImageProfile,
): Promise<Uint8Array | null> {
  if (!images) return null;
  try {
    const source = new Blob([bytes]).stream() as ReadableStream<Uint8Array>;
    const result = await images
      .input(source)
      .transform({ width: profile.normalize.side, height: profile.normalize.side, fit: 'scale-down' })
      .output({ format: 'image/webp', quality: profile.normalize.quality });
    const output = new Uint8Array(await result.response().arrayBuffer());
    // The output is judged like any other upload: only an image that now fits is kept.
    const verdict = judgeImage(measureImage(output), output.byteLength, profile);
    return verdict.action === 'accept' ? output : null;
  } catch {
    return null;
  }
}
