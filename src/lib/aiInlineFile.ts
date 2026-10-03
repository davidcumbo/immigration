import { AI_INLINE_DATA_MAX_CHARS } from './textSecurity';

/**
 * Turns a document file into an attachment the vision model will actually receive.
 *
 * The Worker refuses (HTTP 422) any attachment larger than AI_INLINE_DATA_MAX_CHARS of base64,
 * because one it had to drop used to reach the model as text only. This module is the browser
 * half of that contract: images are re-encoded at successively smaller sizes until one fits,
 * PDFs are sent as-is only when they already fit, and anything else is refused here with a
 * reason the UI can translate — never relabelled as an image, never replaced by a placeholder.
 */

export type AiInlineFileFailure = 'unsupported_type' | 'too_large' | 'unreadable';

export type AiInlineFile =
  | { ok: true; mimeType: 'image/jpeg' | 'application/pdf'; data: string }
  | { ok: false; reason: AiInlineFileFailure };

/** Locale keys for each refusal (see src/lib/i18n/locales). */
export const AI_INLINE_FILE_ERROR_KEYS: Record<AiInlineFileFailure, string> = {
  unsupported_type: 'aiDocUnsupportedType',
  too_large: 'aiDocTooLarge',
  unreadable: 'aiDocUnreadable',
};

/**
 * Tried in order until one fits. A 1280px JPEG still keeps passport and visa text legible,
 * and a typical phone photo of a document lands well under the limit at that size.
 */
export const IMAGE_RENDITIONS = [
  { maxSide: 2048, quality: 0.8 },
  { maxSide: 1600, quality: 0.75 },
  { maxSide: 1280, quality: 0.7 },
  { maxSide: 1024, quality: 0.65 },
] as const;

/** Draws the decoded image at most `maxSide` px on its longer side; returns JPEG base64. */
export type ImageRenderer = (maxSide: number, quality: number) => string;
export type ImageDecoder = (blob: Blob) => Promise<ImageRenderer>;

export async function prepareAiInlineFile(
  blob: Blob,
  decodeImage: ImageDecoder = decodeImageInBrowser,
): Promise<AiInlineFile> {
  const type = (blob.type || '').toLowerCase();

  if (type === 'application/pdf') {
    if (base64Length(blob.size) > AI_INLINE_DATA_MAX_CHARS) return { ok: false, reason: 'too_large' };
    try {
      return { ok: true, mimeType: 'application/pdf', data: await blobToBase64(blob) };
    } catch {
      return { ok: false, reason: 'unreadable' };
    }
  }

  if (!type.startsWith('image/')) return { ok: false, reason: 'unsupported_type' };

  let render: ImageRenderer;
  try {
    render = await decodeImage(blob);
  } catch {
    // e.g. HEIC in a browser that cannot decode it.
    return { ok: false, reason: 'unreadable' };
  }
  for (const { maxSide, quality } of IMAGE_RENDITIONS) {
    let data: string;
    try {
      data = render(maxSide, quality);
    } catch {
      return { ok: false, reason: 'unreadable' };
    }
    if (data && data.length <= AI_INLINE_DATA_MAX_CHARS) return { ok: true, mimeType: 'image/jpeg', data };
  }
  return { ok: false, reason: 'too_large' };
}

function base64Length(bytes: number): number {
  return 4 * Math.ceil(bytes / 3);
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

/** Decodes once, then re-encodes at whatever size each attempt asks for. */
async function decodeImageInBrowser(blob: Blob): Promise<ImageRenderer> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('image_decode_failed'));
      element.src = url;
    });
    const sourceWidth = img.naturalWidth || img.width;
    const sourceHeight = img.naturalHeight || img.height;
    if (!sourceWidth || !sourceHeight) throw new Error('image_decode_failed');

    return (maxSide, quality) => {
      const scale = Math.min(1, maxSide / Math.max(sourceWidth, sourceHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(sourceHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('canvas_unavailable');
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? '';
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}
