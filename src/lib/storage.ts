import { supabase } from './supabase';
import { prepareImageForUpload } from './imageCompression';
import { isHeifFtypBrand, isHeifImageType } from './heifBrands';
import { platformUrl } from './platform';
import { MediaUploadError } from './resumableUpload';

export interface UploadResult {
  url: string;
  key: string;
  /** BlurHash encoded on-device before upload (also stored as `uuid.blurhash` sidecar). */
  blurhash?: string;
}

export interface UploadOptions {
  filename?: string;
  // When true, the object is stored privately and `url` is a short-lived signed URL.
  // Use for sensitive files (e.g. immigration documents). Store `key` in the DB and
  // call getSignedUrl(key) to mint a fresh link when displaying/downloading.
  private?: boolean;
}

/**
 * Public R2 media belongs to this application, so persist an origin-independent path.
 * This keeps an upload working after a preview deployment is replaced, a custom domain
 * changes, or the visitor switches between the apex and www host.
 */
export function stablePublicMediaUrl(url: string): string {
  const match = url.match(/^https?:\/\/[^/?#]+(\/media\/[^?#]+)$/i);
  return match?.[1] ?? url;
}

/**
 * The R2 key behind a public media URL, or null when the URL is not one of ours —
 * a seeded picsum/unsplash avatar, a private signed link, anything external. Callers
 * pass the result to deleteFromR2, so "not ours" has to mean null rather than a guess.
 * Mirrors the per-segment encoding the Worker applies when it builds the URL.
 */
export function mediaKeyFromUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const path = stablePublicMediaUrl(url);
  if (!path.startsWith('/media/')) return null;
  return path
    .slice('/media/'.length)
    .split('/')
    .map(decodeURIComponent)
    .join('/');
}
// Client-side magic byte validation (mirrors Worker)
// Note: This is a UX optimization — Worker is the authoritative check
const MAGIC_BYTES_CLIENT: Record<string, number[][]> = {
  'image/jpeg': [[0xFF, 0xD8, 0xFF]],
  'image/png': [[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]],
  'image/webp': [[0x52, 0x49, 0x46, 0x46], [0x57, 0x45, 0x42, 0x50]],
  'image/gif': [[0x47, 0x49, 0x46, 0x38, 0x37, 0x61], [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]],
  'image/avif': [[0x00, 0x00, 0x00, 0x00, 0x66, 0x74, 0x79, 0x70, 0x61, 0x76, 0x69, 0x66]],
  // Exact brand match is not enough — real HEIC often uses mif1/heix (see heifBrands.ts).
  'image/heic': [],
  'image/heif': [],
  'video/mp4': [[0x00, 0x00, 0x00, 0x00, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6F, 0x6D]],
  'video/webm': [[0x1A, 0x45, 0xDF, 0xA3]],
  'video/quicktime': [[0x00, 0x00, 0x00, 0x00, 0x66, 0x74, 0x79, 0x70, 0x71, 0x74]],
  'audio/ogg': [[0x4F, 0x67, 0x67, 0x53]],
  'audio/webm': [[0x1A, 0x45, 0xDF, 0xA3]],
  'audio/mpeg': [[0xFF, 0xFB], [0xFF, 0xF3], [0x49, 0x44, 0x33]],
  'audio/mp4': [[0x00, 0x00, 0x00, 0x00, 0x66, 0x74, 0x79, 0x70, 0x4D, 0x34, 0x41]],
  'application/pdf': [[0x25, 0x50, 0x44, 0x46]],
  'application/msword': [[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': [
    [0x50, 0x4B, 0x03, 0x04],
  ],
};

async function validateMagicBytesClient(file: File, expectedType: string): Promise<boolean> {
  const headerSize = 16;
  const header = new Uint8Array(await file.slice(0, headerSize).arrayBuffer());
  const type = expectedType.toLowerCase();
  const signatures = MAGIC_BYTES_CLIENT[type] || [];

  for (const sig of signatures) {
    if (sig.length > 0 && sig.every((byte, i) => header[i] === byte)) return true;
  }

  // Offset signatures (WebP, AVIF, HEIC, MP4, etc.)
  if (type === 'image/webp' && header.length >= 12) {
    if (header[8] === 0x57 && header[9] === 0x45 && header[10] === 0x42 && header[11] === 0x50) return true;
  }
  if (isHeifImageType(type) || type === 'image/avif') {
    // AVIF is in the HEIF brand set; keep the dedicated type for callers that declare avif.
    if (isHeifFtypBrand(header)) return true;
  }
  if ((type === 'video/mp4' || type === 'video/quicktime' || type === 'audio/mp4') && header.length >= 12) {
    const ftyp = String.fromCharCode(...header.slice(4, 8));
    if (ftyp === 'ftyp') return true;
  }
  if (type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    if (header[0] === 0x50 && header[1] === 0x4B && header[2] === 0x03 && header[3] === 0x04) return true;
  }

  return false;
}

/** Image formats a picked photo may have before the platform re-encodes it (crop + prepareUpload). */
const PICKABLE_IMAGE_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/heic', 'image/heif',
]);

/**
 * Same hard ceilings as `IMAGE_HARD_LIMITS` in `worker/imageProfile.ts`. The editor refuses
 * here so a security rejection is explained before publish — the Worker still re-measures.
 */
export const PICKED_IMAGE_HARD_LIMITS = {
  MAX_INPUT_BYTES: 15 * 1024 * 1024,
  MAX_SIDE: 12_000,
  MAX_PIXELS: 60_000_000,
} as const;

/** @deprecated Prefer PICKED_IMAGE_HARD_LIMITS.MAX_INPUT_BYTES — kept as the pick-size alias. */
export const PICKED_IMAGE_MAX_BYTES = PICKED_IMAGE_HARD_LIMITS.MAX_INPUT_BYTES;

export type PickedImageProblem =
  | 'not_image'
  | 'unsupported'
  | 'too_large'
  | 'corrupt'
  | 'undecodable'
  | 'dimensions';

/** Guess a pickable MIME from the first bytes when the OS left `file.type` empty or wrong. */
async function sniffPickableImageType(file: File): Promise<string | null> {
  const header = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) return 'image/jpeg';
  if (header.length >= 8 && header[0] === 0x89 && header[1] === 0x50 && header[2] === 0x4e && header[3] === 0x47) return 'image/png';
  if (header.length >= 12 && header[0] === 0x52 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x46
    && header[8] === 0x57 && header[9] === 0x45 && header[10] === 0x42 && header[11] === 0x50) return 'image/webp';
  if (header.length >= 6 && header[0] === 0x47 && header[1] === 0x49 && header[2] === 0x46) return 'image/gif';
  if (isHeifFtypBrand(header)) {
    const brand = String.fromCharCode(header[8], header[9], header[10], header[11]).toLowerCase();
    return brand === 'avif' || brand === 'avis' ? 'image/avif' : 'image/heic';
  }
  return null;
}

type DecodedPixels = { width: number; height: number } | false | 'unknown';

/**
 * Pixel size when the browser can decode the file. `unknown` means this environment
 * could not prove either way (no createImageBitmap, or a headless <img> with 0×0) — the
 * Worker still measures on upload; we only refuse when decode clearly fails or the size
 * is past the hard ceilings.
 */
async function readDecodedPixels(file: Blob): Promise<DecodedPixels> {
  let bitmapTried = false;
  if (typeof createImageBitmap === 'function') {
    bitmapTried = true;
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      const width = bitmap.width;
      const height = bitmap.height;
      bitmap.close();
      if (width > 0 && height > 0) return { width, height };
    } catch {
      // Fall through to <img> — some browsers decode there what createImageBitmap refuses.
    }
  }
  if (typeof document === 'undefined') return bitmapTried ? false : 'unknown';
  let url: string;
  try {
    url = URL.createObjectURL(file);
  } catch {
    return false;
  }
  try {
    const image = new Image();
    image.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('decode failed'));
      image.src = url;
    });
    if (image.naturalWidth > 0 && image.naturalHeight > 0) {
      return { width: image.naturalWidth, height: image.naturalHeight };
    }
    // Headless / jsdom often "loads" with 0×0; only a real bitmap failure is decisive.
    return bitmapTried ? false : 'unknown';
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Whether the browser can turn the bytes into pixels. `unknown` means this environment
 * could not prove either way — the Worker still measures on upload.
 */
export async function canDecodeImage(file: Blob): Promise<boolean | 'unknown'> {
  const pixels = await readDecodedPixels(file);
  if (pixels === 'unknown') return 'unknown';
  if (pixels === false) return false;
  return true;
}

function exceedsHardDimensions(width: number, height: number): boolean {
  const side = Math.max(width, height);
  return side > PICKED_IMAGE_HARD_LIMITS.MAX_SIDE
    || width * height > PICKED_IMAGE_HARD_LIMITS.MAX_PIXELS;
}

/**
 * The platform's check for a photo the moment it is picked — before any crop or preview — using
 * the same signature table and hard ceilings as the Worker. A courtesy that explains the
 * security rule in the editor; the Worker measures the bytes again on upload.
 */
export async function checkPickedImage(file: File): Promise<PickedImageProblem | null> {
  if (file.size > PICKED_IMAGE_MAX_BYTES) return 'too_large';
  if (file.size === 0) return 'corrupt';

  let type = (file.type || '').toLowerCase();
  if (!type.startsWith('image/')) {
    const sniffed = await sniffPickableImageType(file);
    if (!sniffed) return 'not_image';
    type = sniffed;
  }
  if (!PICKABLE_IMAGE_TYPES.has(type)) return 'unsupported';
  if (!(await validateMagicBytesClient(file, type))) return 'corrupt';

  const pixels = await readDecodedPixels(file);
  if (pixels === false) return 'undecodable';
  if (pixels !== 'unknown' && exceedsHardDimensions(pixels.width, pixels.height)) return 'dimensions';
  return null;
}

/**
 * Compresses whatever is about to be uploaded — the ONE place every upload passes through,
 * so a new screen that uploads a photo or a clip gets this without having to remember it.
 *
 * Images are resized and re-encoded (src/lib/imageCompression.ts); MP4/MOV video is brought
 * to the delivery profile (src/lib/shortsCompression.ts, loaded on demand). Anything else —
 * PDFs, audio, GIFs — is passed through untouched. This is a courtesy to the uploader's
 * data plan and to whoever views the result; the Worker measures the bytes that arrive and
 * enforces its own limits regardless.
 */
export async function prepareUpload(
  file: File | Blob, name: string, isPrivate: boolean,
): Promise<{ file: File | Blob; name: string }> {
  if (file.type.startsWith('image/')) {
    return prepareImageForUpload(file, name, isPrivate ? 'document' : 'standard');
  }
  if (file.type === 'video/mp4' || file.type === 'video/quicktime') {
    const { prepareVideoForDelivery } = await import('./shortsCompression');
    const source = file instanceof File ? file : new File([file], name, { type: file.type });
    const prepared = await prepareVideoForDelivery(source);
    if (prepared.mode === 'original') return { file, name };
    const dot = name.lastIndexOf('.');
    return { file: prepared.file, name: `${dot > 0 ? name.slice(0, dot) : name}.mp4` };
  }
  return { file, name };
}

// Uploads a file to Cloudflare R2 via the Worker's authenticated /api/upload endpoint.
// Public uploads return a stable /media URL; private uploads return a signed URL + key.
// Replaces supabase.storage.from(bucket).upload()+getPublicUrl().
export async function uploadToR2(
  bucket: string,
  source: File | Blob,
  options: UploadOptions = {}
): Promise<UploadResult> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('You must be signed in to upload files.');

  // Compressed before anything else looks at it: the checks below, and the bytes sent,
  // are of the file that will actually be uploaded.
  const prepared = await prepareUpload(
    source, options.filename || (source as File).name || 'upload', Boolean(options.private),
  );
  const file = prepared.file;

  // HIGH #5: Client-side pre-check (Worker will re-validate)
  if (file instanceof File) {
    const contentType = file.type || 'application/octet-stream';
    if (!await validateMagicBytesClient(file, contentType)) {
      throw new MediaUploadError(
        'Não foi possível ler esta imagem. Usa um ficheiro JPEG, PNG ou WebP válido.',
        'image_unreadable',
        false,
      );
    }
  }

  // Raw body (not multipart): the zone's managed WAF / bot challenge has answered HTML for
  // multipart /api/upload before the Worker ran — zero Worker metrics for days while raw
  // story-video parts on /api/stories/upload/* still succeeded. Headers carry bucket/visibility.
  const contentType = (file instanceof File ? file.type : (file as Blob).type) || 'application/octet-stream';
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
    'Content-Type': contentType,
    'X-Upload-Bucket': bucket,
    'X-Upload-Filename': prepared.name || 'upload',
  };
  if (options.private) headers['X-Upload-Visibility'] = 'private';

  // BlurHash for feed/avatar placeholders — encoded here so the Worker never needs a pixel decoder.
  let blurhash: string | undefined;
  if (!options.private && contentType.startsWith('image/') && contentType !== 'image/gif') {
    try {
      const { encodeBlurhashFromBlob } = await import('./encodeBlurhash');
      blurhash = (await encodeBlurhashFromBlob(file)) ?? undefined;
      if (blurhash) headers['X-Upload-Blurhash'] = blurhash;
    } catch {
      /* non-fatal — canonical upload still proceeds */
    }
  }

  const res = await fetch(platformUrl('/api/upload'), {
    method: 'POST',
    headers,
    body: file,
  });

  if (!res.ok) {
    const responseType = (res.headers.get('content-type') || '').toLowerCase();
    const mitigated = res.headers.get('cf-mitigated');
    const err = responseType.includes('application/json')
      ? await res.json().catch(() => ({})) as { error?: string; code?: string }
      : ({} as { error?: string; code?: string });
    // HTML / challenge pages have no JSON `error` — never collapse them to the opaque English
    // "Upload failed." that hid the edge block for story photos.
    if (mitigated || responseType.includes('text/html') || (!err.error && !err.code)) {
      throw new MediaUploadError(
        'A proteção da rede bloqueou o envio. Atualiza a página e tenta de novo.',
        mitigated || responseType.includes('text/html') ? 'edge_blocked' : 'upload_failed',
        false,
        res.status,
      );
    }
    const message = err.error || 'Não foi possível enviar o ficheiro.';
    const code = err.code || undefined;
    // Preserve storage entitlement failures so the UI can say storage is down, not the photo.
    if (code === 'storage_unavailable' || /storage|R2|10042/i.test(message)) {
      throw new MediaUploadError(`storage_unavailable: ${message}`, 'storage_unavailable', false, res.status);
    }
    // Image / type refusals must never be retried as "network" — the bytes were refused.
    if (code?.startsWith('image_') || res.status === 415 || res.status === 413) {
      throw new MediaUploadError(message, code || 'image_rejected', false, res.status);
    }
    if (res.status === 429) {
      throw new MediaUploadError(message, code || 'rate_limited', false, 429);
    }
    throw new MediaUploadError(message, code, res.status >= 500, res.status);
  }
  const result = (await res.json()) as UploadResult;
  if (options.private) return result;
  return {
    ...result,
    url: stablePublicMediaUrl(result.url),
    ...(blurhash ? { blurhash } : {}),
  };
}

// Uploads a file straight to Supabase Storage (not R2/the Worker) and returns its public URL.
// Deliberately separate from uploadToR2: this is for the one case that has to live in
// Supabase Storage specifically (the News Centre's cover images), so a caller has to opt into
// it by name rather than it quietly becoming a second default. `bucket` must be a public
// bucket with `allowed_mime_types`/`file_size_limit` already set on it (see the bucket's
// creating migration) — that server-side config, not this function, is the real backstop;
// the client-side magic-byte check below is the same UX pre-check uploadToR2 does, not the
// authoritative one. Row Level Security on storage.objects decides who may actually write
// into this bucket; this function has no elevated privilege of its own.
export async function uploadToSupabaseStorage(
  bucket: string,
  source: File | Blob,
  options: UploadOptions = {}
): Promise<UploadResult> {
  const { data: sessionData } = await supabase.auth.getSession();
  const userId = sessionData.session?.user?.id;
  if (!userId) throw new Error('You must be signed in to upload files.');

  // Same compression as uploadToR2 — this bucket's size limit is enforced by Supabase
  // Storage itself, and a compressed image is what keeps an honest upload under it.
  const prepared = await prepareUpload(
    source, options.filename || (source instanceof File ? source.name : 'upload'), false,
  );
  const file = prepared.file;

  const contentType = (file instanceof File ? file.type : (file as Blob).type) || 'application/octet-stream';
  if (file instanceof File) {
    if (!await validateMagicBytesClient(file, contentType)) {
      throw new Error('File content does not match its type. Please check the file and try again.');
    }
  }

  // Namespaced by uploader id, same convention as the R2 keys above — it's what the
  // matching storage.objects RLS policy checks ownership against.
  const rawName = prepared.name;
  const ext = rawName.includes('.') ? rawName.split('.').pop() : 'jpg';
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;

  const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType, upsert: false });
  if (error) throw new Error(error.message || 'Upload failed.');

  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  return { url: data.publicUrl, key: path };
}

// Mints a fresh short-lived signed URL for a private object key the current user owns.
export async function getSignedUrl(key: string): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('You must be signed in.');
  const res = await fetch(platformUrl('/api/sign'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ key }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Could not sign URL.');
  }
  const { url } = (await res.json()) as { url: string };
  return url;
}

// Deletes an object the current user owns (key must contain /<userId>/).
export async function deleteFromR2(key: string): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return;
  await fetch(platformUrl('/api/delete'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ key }),
  });
}
