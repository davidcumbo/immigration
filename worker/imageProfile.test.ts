/**
 * Image uploads — the server-side profile.
 *
 * Every case here is an input the upload route can receive from someone who is NOT running
 * the app's own compression: a stale client, a script, or a deliberately crafted file.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  IMAGE_HARD_LIMITS,
  IMAGE_PROFILES,
  judgeImage,
  measureImage,
  normalizeImage,
  storedImageType,
  type ImagesBinding,
} from './imageProfile';

const bytes = (...parts: Array<number[] | string | Uint8Array>) => {
  const chunks = parts.map((p) => (typeof p === 'string' ? Array.from(p, (c) => c.charCodeAt(0)) : Array.from(p)));
  return new Uint8Array(chunks.flat());
};
const be16 = (n: number) => [(n >> 8) & 255, n & 255];
const be32 = (n: number) => [(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const le16 = (n: number) => [n & 255, (n >> 8) & 255];
const le24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];

function png(width: number, height: number) {
  return bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], be32(13), 'IHDR', be32(width), be32(height), [8, 2, 0, 0, 0]);
}
/** A JPEG whose frame header sits behind an EXIF-sized APP1 block, as camera files do. */
function jpeg(width: number, height: number, exifBytes = 4000) {
  return bytes(
    [0xff, 0xd8], [0xff, 0xe1], be16(exifBytes + 2), new Uint8Array(exifBytes),
    [0xff, 0xdb], be16(4), [0, 0],
    [0xff, 0xc0], be16(11), [8], be16(height), be16(width), [3, 0, 0, 0],
  );
}
function gif(width: number, height: number) {
  return bytes('GIF89a', le16(width), le16(height), [0, 0, 0, 0, 0, 0]);
}
function webpExtended(width: number, height: number) {
  return bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8X', [10, 0, 0, 0], [0, 0, 0, 0], le24(width - 1), le24(height - 1));
}
function webpLossy(width: number, height: number) {
  return bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8 ', [0, 0, 0, 0], [0, 0, 0], [0x9d, 0x01, 0x2a], le16(width), le16(height));
}
function webpLossless(width: number, height: number) {
  const bits = (width - 1) | ((height - 1) << 14);
  return bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'VP8L', [0, 0, 0, 0], [0x2f],
    [bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >>> 24) & 255], [0, 0, 0, 0, 0]);
}
const heic = () => bytes([0, 0, 0, 24], 'ftyp', 'heic', [0, 0, 0, 0], 'mif1heic');

describe('measureImage — dimensions come from the bytes', () => {
  it('reads a PNG', () => {
    expect(measureImage(png(4032, 3024))).toEqual({ format: 'png', width: 4032, height: 3024 });
  });

  it('reads a JPEG whose frame header is behind a large EXIF block', () => {
    expect(measureImage(jpeg(4032, 3024, 60_000))).toEqual({ format: 'jpeg', width: 4032, height: 3024 });
  });

  it('reads all three WebP encodings', () => {
    expect(measureImage(webpExtended(1600, 1200))).toEqual({ format: 'webp', width: 1600, height: 1200 });
    expect(measureImage(webpLossy(1600, 1200))).toEqual({ format: 'webp', width: 1600, height: 1200 });
    expect(measureImage(webpLossless(1600, 1200))).toEqual({ format: 'webp', width: 1600, height: 1200 });
  });

  it('reads a GIF', () => {
    expect(measureImage(gif(480, 270))).toEqual({ format: 'gif', width: 480, height: 270 });
  });

  it('recognises HEIC/AVIF without trusting any dimensions', () => {
    expect(measureImage(heic())).toEqual({ format: 'heif', width: 0, height: 0 });
  });

  it('refuses a file that only STARTS like an image', () => {
    // The old check stopped at the first bytes; this is what it let through.
    expect(measureImage(bytes([0xff, 0xd8, 0xff, 0xe0], '<script>alert(1)</script>', new Uint8Array(64)))).toBeNull();
    expect(measureImage(bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], new Uint8Array(32)))).toBeNull();
    expect(measureImage(bytes('RIFF', [0, 0, 0, 0], 'WEBP', 'JUNK', new Uint8Array(32)))).toBeNull();
  });

  it('refuses things that are not images at all', () => {
    expect(measureImage(bytes('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'))).toBeNull();
    expect(measureImage(bytes('%PDF-1.7', new Uint8Array(32)))).toBeNull();
    expect(measureImage(new Uint8Array(4))).toBeNull();
  });

  it('refuses zero-sized dimensions', () => {
    expect(measureImage(png(0, 100))).toBeNull();
    expect(measureImage(gif(0, 0))).toBeNull();
  });

  it('does not spin on a JPEG made of endless empty segments', () => {
    const segments = new Uint8Array(4 * 5000 + 2);
    segments[0] = 0xff; segments[1] = 0xd8;
    for (let i = 0; i < 5000; i++) segments.set([0xff, 0xe0, 0x00, 0x02], 2 + i * 4);
    expect(measureImage(segments)).toBeNull();
  });
});

describe('judgeImage', () => {
  const standard = IMAGE_PROFILES.standard;
  const KB = 1024;

  it('accepts what the app itself produces', () => {
    expect(judgeImage({ format: 'webp', width: 1600, height: 1200 }, 300 * KB, standard)).toEqual({ action: 'accept' });
    expect(judgeImage({ format: 'jpeg', width: 1200, height: 1600 }, 850 * KB, standard)).toEqual({ action: 'accept' });
  });

  it('normalizes a raw camera photo instead of storing it', () => {
    expect(judgeImage({ format: 'jpeg', width: 4032, height: 3024 }, 4200 * KB, standard)).toEqual({ action: 'normalize' });
  });

  it('normalizes an image that is small in pixels but heavy in bytes', () => {
    expect(judgeImage({ format: 'png', width: 1000, height: 1000 }, 3000 * KB, standard)).toEqual({ action: 'normalize' });
  });

  it('always normalizes HEIC, which Android and Chrome cannot display', () => {
    expect(judgeImage({ format: 'heif', width: 0, height: 0 }, 200 * KB, standard)).toEqual({ action: 'normalize' });
  });

  it('refuses anything over the input ceiling before looking inside it', () => {
    expect(judgeImage({ format: 'jpeg', width: 800, height: 600 }, IMAGE_HARD_LIMITS.MAX_INPUT_BYTES + 1, standard))
      .toEqual({ action: 'reject', reason: 'image_too_large' });
  });

  it('refuses a decompression bomb outright rather than handing it to a decoder', () => {
    // A few kilobytes claiming 30000 x 30000 pixels.
    expect(judgeImage({ format: 'png', width: 30_000, height: 30_000 }, 40 * KB, standard))
      .toEqual({ action: 'reject', reason: 'image_dimensions' });
    expect(judgeImage({ format: 'png', width: 9000, height: 9000 }, 40 * KB, standard))
      .toEqual({ action: 'reject', reason: 'image_dimensions' });
  });

  it('refuses an unreadable file', () => {
    expect(judgeImage(null, 10 * KB, standard)).toEqual({ action: 'reject', reason: 'image_unreadable' });
  });

  it('gives GIFs their own small budget', () => {
    expect(judgeImage({ format: 'gif', width: 480, height: 270 }, 2000 * KB, standard)).toEqual({ action: 'accept' });
    expect(judgeImage({ format: 'gif', width: 480, height: 270 }, 9000 * KB, standard)).toEqual({ action: 'normalize' });
    expect(judgeImage({ format: 'gif', width: 1920, height: 1080 }, 2000 * KB, standard)).toEqual({ action: 'normalize' });
  });

  it('lets a private document keep more pixels than a public image', () => {
    const scan = { format: 'jpeg' as const, width: 2400, height: 1800 };
    expect(judgeImage(scan, 1500 * KB, standard)).toEqual({ action: 'normalize' });
    expect(judgeImage(scan, 1500 * KB, IMAGE_PROFILES.document)).toEqual({ action: 'accept' });
  });
});

describe('storedImageType — never from the declared type', () => {
  it('maps the measured format', () => {
    expect(storedImageType('jpeg')).toEqual({ contentType: 'image/jpeg', extension: 'jpg' });
    expect(storedImageType('webp')).toEqual({ contentType: 'image/webp', extension: 'webp' });
  });

  it('has no stored form for HEIC: it is only ever kept re-encoded', () => {
    expect(storedImageType('heif')).toBeNull();
  });
});

describe('normalizeImage — fails closed', () => {
  const standard = IMAGE_PROFILES.standard;
  const binding = (output: Uint8Array | Error): ImagesBinding => ({
    input: () => ({
      transform: () => ({
        output: async () => {
          if (output instanceof Error) throw output;
          return { response: () => new Response(output) };
        },
      }),
    }),
  });

  it('returns the re-encoded image when it now fits', async () => {
    const out = await normalizeImage(binding(webpExtended(1600, 1200)), jpeg(4032, 3024), standard);
    expect(out && measureImage(out)).toEqual({ format: 'webp', width: 1600, height: 1200 });
  });

  it('asks for the profile size and never to upscale', async () => {
    const transform = vi.fn(() => ({ output: async () => ({ response: () => new Response(webpExtended(800, 600)) }) }));
    await normalizeImage({ input: () => ({ transform }) } as unknown as ImagesBinding, png(800, 600), standard);
    expect(transform).toHaveBeenCalledWith({ width: 1600, height: 1600, fit: 'scale-down' });
  });

  it('returns null with no binding — the caller then refuses the upload', async () => {
    await expect(normalizeImage(undefined, jpeg(4032, 3024), standard)).resolves.toBeNull();
  });

  it('returns null when the service errors', async () => {
    await expect(normalizeImage(binding(new Error('9402')), jpeg(4032, 3024), standard)).resolves.toBeNull();
  });

  it('returns null when the output is not itself an in-profile image', async () => {
    await expect(normalizeImage(binding(bytes('not an image at all')), jpeg(4032, 3024), standard)).resolves.toBeNull();
    await expect(normalizeImage(binding(webpExtended(5000, 5000)), jpeg(4032, 3024), standard)).resolves.toBeNull();
  });
});
