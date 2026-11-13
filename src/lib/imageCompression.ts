/**
 * Image compression on the uploader's device, before upload.
 *
 * Every image the platform stores goes through here, because every image upload goes through
 * `uploadToR2` / `uploadToSupabaseStorage` and both call this first. A phone camera photo is
 * 3–6 MB and 12 megapixels; it leaves as a few hundred kilobytes at the size it is actually
 * displayed. Re-encoding through a canvas also drops the EXIF block, which on a camera photo
 * includes the GPS position it was taken at.
 *
 * NOTHING HERE IS A SECURITY CONTROL. The Worker measures the bytes that arrive and applies
 * its own ceilings (worker/imageProfile.ts) — it re-encodes or refuses anything outside
 * them, whatever this code did or did not do. The targets below sit under those ceilings so
 * that what this produces is always accepted as-is.
 */

import { meteredNetwork, uploadHighQuality } from './dataUsage';

export interface ImageTarget {
  /** Longest side of the output, in pixels. Never upscaled. */
  maxSide: number;
  /** What the encoder aims to stay under; it steps quality and then size down to get there. */
  maxBytes: number;
  quality: number;
}

export const IMAGE_UPLOAD_TARGETS = Object.freeze({
  /** Everything shown in the product, on a normal connection. */
  standard: { maxSide: 1600, maxBytes: 900 * 1024, quality: 0.82 },
  /** The higher upload, chosen in Settings. Still inside the server's standard ceiling. */
  high: { maxSide: 1920, maxBytes: 1600 * 1024, quality: 0.9 },
  /** A metered connection, when the member did not ask for the higher upload. */
  metered: { maxSide: 1080, maxBytes: 450 * 1024, quality: 0.72 },
  /** Private uploads — scanned documents keep more pixels so small print stays legible. */
  document: { maxSide: 2400, maxBytes: 2500 * 1024, quality: 0.88 },
} as const satisfies Record<string, ImageTarget>);

/** The target a photo actually uses. Documents stay sharp. A public photo follows the upload switch and the network. */
export function chooseImageUploadTarget(kind: 'standard' | 'document'): ImageTarget {
  if (kind === 'document') return IMAGE_UPLOAD_TARGETS.document;
  if (uploadHighQuality()) return IMAGE_UPLOAD_TARGETS.high;
  if (meteredNetwork()) return IMAGE_UPLOAD_TARGETS.metered;
  return IMAGE_UPLOAD_TARGETS.standard;
}

/** Formats a browser can decode into a canvas and that are worth re-encoding. */
const COMPRESSIBLE = new Set([
  'image/jpeg', 'image/jpg', 'image/jfif', 'image/pjpeg', 'image/png', 'image/webp',
  'image/avif', 'image/heic', 'image/heif', 'image/bmp',
]);

/**
 * Whether a file is an image this module should touch. GIF is left alone on purpose: a
 * canvas keeps only its first frame, and silently turning an animation into a still is
 * worse than sending it as it is (the server has its own, smaller budget for GIFs).
 */
export function isCompressibleImage(type: string): boolean {
  return COMPRESSIBLE.has(type.toLowerCase());
}

/** Output dimensions for a source, fitted inside `maxSide` without ever enlarging it. */
export function planImageSize(
  width: number, height: number, maxSide: number,
): { width: number; height: number; resized: boolean } {
  const longest = Math.max(width, height);
  if (!(longest > 0)) return { width: 0, height: 0, resized: false };
  const scale = Math.min(1, maxSide / longest);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: scale < 1,
  };
}

const EXTENSIONS: Record<string, string> = {
  'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png',
};

/** Swaps a file name's extension for the one matching the bytes it now holds. */
export function renameForType(name: string, type: string): string {
  const extension = EXTENSIONS[type];
  if (!extension) return name;
  const dot = name.lastIndexOf('.');
  return `${dot > 0 ? name.slice(0, dot) : name || 'image'}.${extension}`;
}

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

async function decode(blob: Blob): Promise<Decoded | null> {
  // `from-image` applies the EXIF rotation, so a portrait phone photo is not stored sideways
  // once the EXIF block that said "rotate me" has been dropped by the re-encode.
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // Fall through: some browsers decode a format in <img> that createImageBitmap refuses.
    }
  }
  if (typeof document === 'undefined') return null;
  let url: string;
  try {
    url = URL.createObjectURL(blob);
  } catch {
    // Decoding must never be the reason an upload fails: no decoder means "send as it is".
    return null;
  }
  try {
    const image = new Image();
    image.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('decode failed'));
      image.src = url;
    });
    return {
      source: image, width: image.naturalWidth, height: image.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch {
    URL.revokeObjectURL(url);
    return null;
  }
}

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), type, quality);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Compresses an image to a target. Returns the ORIGINAL blob whenever it could not do
 * better — a format it does not handle, a decode failure, or an output that came out larger
 * than what it started with — so the worst case is the upload this replaced, judged by the
 * server like any other.
 */
export async function compressImage(blob: Blob, target: ImageTarget): Promise<Blob> {
  if (!isCompressibleImage(blob.type) || typeof document === 'undefined') return blob;

  const decoded = await decode(blob);
  if (!decoded || !(decoded.width > 0) || !(decoded.height > 0)) return blob;

  try {
    let size = planImageSize(decoded.width, decoded.height, target.maxSide);
    const mayHaveAlpha = blob.type !== 'image/jpeg' && blob.type !== 'image/jpg'
      && blob.type !== 'image/jfif' && blob.type !== 'image/pjpeg' && blob.type !== 'image/bmp';
    let quality = target.quality;
    let best: Blob | null = null;

    // At most four passes: the first at the target, then quality down, then size down.
    for (let pass = 0; pass < 4; pass++) {
      const canvas = document.createElement('canvas');
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext('2d');
      if (!context) return blob;
      context.imageSmoothingQuality = 'high';
      context.drawImage(decoded.source, 0, 0, size.width, size.height);

      // WebP first. Safari cannot encode it and does not say so — it hands back a PNG — so
      // the type that actually came back is checked rather than assumed.
      let out = await encode(canvas, 'image/webp', quality);
      if (!out || out.type !== 'image/webp') {
        if (mayHaveAlpha) {
          // JPEG has no transparency; flatten onto white rather than letting it go black.
          context.globalCompositeOperation = 'destination-over';
          context.fillStyle = '#ffffff';
          context.fillRect(0, 0, size.width, size.height);
        }
        out = await encode(canvas, 'image/jpeg', quality);
      }
      if (!out) break;
      if (!best || out.size < best.size) best = out;
      if (out.size <= target.maxBytes) break;

      if (quality > 0.62) quality -= 0.12;
      else size = planImageSize(size.width, size.height, Math.round(Math.max(size.width, size.height) * 0.8));
    }

    if (!best) return blob;
    // Keep the source when re-encoding gained nothing and it needed no resize: a second
    // lossy pass that makes the file bigger helps nobody.
    if (best.size >= blob.size && !planImageSize(decoded.width, decoded.height, target.maxSide).resized) {
      return blob;
    }
    return best;
  } catch {
    return blob;
  } finally {
    decoded.release();
  }
}

/**
 * The upload-facing form: takes whatever the caller was about to send, and returns the
 * file to send instead plus the name it should travel under (the extension has to follow
 * the bytes — the server names the stored object from what it measures, but a mismatched
 * name is still a lie worth not telling).
 */
export async function prepareImageForUpload(
  file: Blob, name: string, kind: 'standard' | 'document',
): Promise<{ file: Blob; name: string }> {
  if (!isCompressibleImage(file.type)) return { file, name };
  const compressed = await compressImage(file, chooseImageUploadTarget(kind));
  if (compressed === file) return { file, name };
  return { file: compressed, name: renameForType(name, compressed.type) };
}
