import { encode } from 'blurhash';

const HASH_SIDE = 32;
const HASH_X = 4;
const HASH_Y = 3;

/**
 * Encode a BlurHash from an image Blob on the uploader's device (before upload).
 * Failure is non-fatal — the Worker still stores the canonical image.
 */
export async function encodeBlurhashFromBlob(blob: Blob): Promise<string | null> {
  if (typeof createImageBitmap !== 'function' && typeof Image === 'undefined') return null;
  try {
    const bitmap = typeof createImageBitmap === 'function'
      ? await createImageBitmap(blob)
      : await loadImageElement(blob);
    const canvas = document.createElement('canvas');
    canvas.width = HASH_SIDE;
    canvas.height = HASH_SIDE;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      if ('close' in bitmap) bitmap.close();
      return null;
    }
    ctx.drawImage(bitmap as CanvasImageSource, 0, 0, HASH_SIDE, HASH_SIDE);
    if ('close' in bitmap) bitmap.close();
    const { data, width, height } = ctx.getImageData(0, 0, HASH_SIDE, HASH_SIDE);
    return encode(data, width, height, HASH_X, HASH_Y);
  } catch {
    return null;
  }
}

function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('decode'));
    };
    img.src = url;
  });
}
