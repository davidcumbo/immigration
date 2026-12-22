/**
 * Feed / avatar image siblings written at upload time (best-effort).
 *
 *   uuid.ext → uuid.w150|w400|w800|w1080 .avif|webp
 *
 * BlurHash text is stored when the client sends `X-Upload-Blurhash` (encoded on device).
 * Missing IMAGES or a transform failure must never fail the main upload.
 */
import type { ImagesBinding } from './imageProfile';

export const VARIANT_BUCKETS = new Set([
  'avatars',
  'stories',
  'publicity',
  'accommodation-photos',
  'talent-photos',
  'chat_images',
  'group-images',
]);

type MediaLike = {
  put(key: string, value: ArrayBuffer | ArrayBufferView | string | ReadableStream | Blob, options?: { httpMetadata?: { contentType: string } }): Promise<unknown>;
  delete(key: string): Promise<unknown>;
};

type EnvLike = {
  MEDIA?: MediaLike;
  IMAGES?: ImagesBinding;
};

async function transformBytes(
  images: ImagesBinding,
  bytes: Uint8Array,
  side: number,
  format: 'image/avif' | 'image/webp',
  quality: number,
): Promise<Uint8Array | null> {
  try {
    const source = new Blob([bytes]).stream() as ReadableStream<Uint8Array>;
    // ImagesBinding typings historically listed WebP only; AVIF is accepted at runtime.
    const result = await images
      .input(source)
      .transform({ width: side, height: side, fit: 'scale-down' })
      .output({ format: format as 'image/webp', quality });
    const out = new Uint8Array(await result.response().arrayBuffer());
    if (out.byteLength < 16) return null;
    return out;
  } catch {
    return null;
  }
}

async function storeSized(
  env: EnvLike,
  fullKey: string,
  bytes: Uint8Array,
  side: number,
  label: 'w150' | 'w400' | 'w800' | 'w1080',
  quality: number,
): Promise<void> {
  if (!env.IMAGES || !env.MEDIA) return;
  const avifKey = fullKey.replace(/\.[a-z0-9]+$/i, `.${label}.avif`);
  const webpKey = fullKey.replace(/\.[a-z0-9]+$/i, `.${label}.webp`);
  if (avifKey === fullKey) return;

  const avif = await transformBytes(env.IMAGES, bytes, side, 'image/avif', quality);
  if (avif && avif.byteLength < 1_500_000) {
    await env.MEDIA.put(avifKey, avif, { httpMetadata: { contentType: 'image/avif' } });
    return;
  }
  const webp = await transformBytes(env.IMAGES, bytes, side, 'image/webp', quality);
  if (webp && webp.byteLength < 1_500_000) {
    await env.MEDIA.put(webpKey, webp, { httpMetadata: { contentType: 'image/webp' } });
  }
}

/** BlurHash is ASCII; refuse anything that is not a plausible hash. */
export function sanitizeBlurhashHeader(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (trimmed.length < 6 || trimmed.length > 128) return null;
  if (!/^[\w#$%*+\-.[\]^_/:;<=>?@{|}~]+$/.test(trimmed)) return null;
  return trimmed;
}

export async function storePublicImageDerivatives(
  env: EnvLike,
  fullKey: string,
  bytes: Uint8Array,
  blurhash: string | null,
): Promise<void> {
  if (!env.MEDIA) return;
  if (blurhash) {
    const hashKey = fullKey.replace(/\.[a-z0-9]+$/i, '.blurhash');
    if (hashKey !== fullKey) {
      await env.MEDIA.put(hashKey, blurhash, { httpMetadata: { contentType: 'text/plain; charset=utf-8' } });
    }
  }
  await storeSized(env, fullKey, bytes, 150, 'w150', 60);
  await storeSized(env, fullKey, bytes, 400, 'w400', 62);
  await storeSized(env, fullKey, bytes, 800, 'w800', 70);
  await storeSized(env, fullKey, bytes, 1080, 'w1080', 72);
}

export async function deleteImageDerivatives(env: EnvLike, fullKey: string): Promise<void> {
  if (!env.MEDIA) return;
  const stems = [
    '.w150.avif', '.w150.webp', '.w400.avif', '.w400.webp',
    '.w800.avif', '.w800.webp', '.w1080.avif', '.w1080.webp',
    '.blurhash', '.lqip.webp',
  ];
  await Promise.all(stems.map(async (suffix) => {
    const key = fullKey.replace(/\.[a-z0-9]+$/i, suffix);
    if (key !== fullKey) await env.MEDIA!.delete(key).catch(() => {});
  }));
}
