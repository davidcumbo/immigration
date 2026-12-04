import { describe, expect, it, vi } from 'vitest';
import {
  checkPickedImage,
  mediaKeyFromUrl,
  PICKED_IMAGE_HARD_LIMITS,
  PICKED_IMAGE_MAX_BYTES,
  stablePublicMediaUrl,
} from './storage';

function jpegStub(bytes = 64): File {
  const data = new Uint8Array(bytes);
  data[0] = 0xff; data[1] = 0xd8; data[2] = 0xff; data[3] = 0xe0;
  return new File([data], 'photo.jpg', { type: 'image/jpeg' });
}

describe('checkPickedImage', () => {
  it('refuses an empty file and a non-image', async () => {
    expect(await checkPickedImage(new File([], 'x.jpg', { type: 'image/jpeg' }))).toBe('corrupt');
    expect(await checkPickedImage(new File([new Uint8Array([1, 2, 3])], 'x.pdf', { type: 'application/pdf' })))
      .toBe('not_image');
  });

  it('accepts a JPEG whose type the OS left blank, by sniffing the bytes', async () => {
    const data = new Uint8Array(64);
    data[0] = 0xff; data[1] = 0xd8; data[2] = 0xff;
    const blank = new File([data], 'IMG_001.JPG', { type: '' });
    // Decode may be unknown in jsdom — sniff + magic must still pass.
    expect(await checkPickedImage(blank)).toBeNull();
  });

  it('refuses a declared JPEG whose bytes are not JPEG', async () => {
    expect(await checkPickedImage(new File([new Uint8Array([0, 1, 2, 3, 4, 5])], 'lie.jpg', { type: 'image/jpeg' })))
      .toBe('corrupt');
  });

  it('mirrors the Worker hard size ceiling so the editor explains the rule before publish', async () => {
    expect(PICKED_IMAGE_MAX_BYTES).toBe(PICKED_IMAGE_HARD_LIMITS.MAX_INPUT_BYTES);
    expect(PICKED_IMAGE_MAX_BYTES).toBe(15 * 1024 * 1024);
    const oversized = new File([new Uint8Array(PICKED_IMAGE_MAX_BYTES + 1)], 'huge.jpg', { type: 'image/jpeg' });
    expect(await checkPickedImage(oversized)).toBe('too_large');
  });

  it('refuses decoded pixels past the Worker hard dimensions ceiling', async () => {
    const createImageBitmap = vi.fn(async () => ({
      width: PICKED_IMAGE_HARD_LIMITS.MAX_SIDE + 1,
      height: 100,
      close: () => undefined,
    }));
    vi.stubGlobal('createImageBitmap', createImageBitmap);
    try {
      expect(await checkPickedImage(jpegStub())).toBe('dimensions');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('builds a stub the magic check accepts', () => {
    expect(jpegStub().type).toBe('image/jpeg');
  });
});

describe('stablePublicMediaUrl', () => {
  it('removes a temporary deployment origin from public R2 media', () => {
    expect(stablePublicMediaUrl('https://abc123.immi7.pages.dev/media/avatars/user/image.webp'))
      .toBe('/media/avatars/user/image.webp');
  });

  it('keeps an already stable public media path unchanged', () => {
    expect(stablePublicMediaUrl('/media/avatars/user/image.webp'))
      .toBe('/media/avatars/user/image.webp');
  });

  it('does not rewrite private signed or external image URLs', () => {
    expect(stablePublicMediaUrl('https://immi7.pages.dev/private/avatar?exp=1&sig=x'))
      .toBe('https://immi7.pages.dev/private/avatar?exp=1&sig=x');
    expect(stablePublicMediaUrl('https://images.example/avatar.jpg'))
      .toBe('https://images.example/avatar.jpg');
  });
});

describe('mediaKeyFromUrl', () => {
  it('reads the key from a stored media path and from a legacy absolute one', () => {
    expect(mediaKeyFromUrl('/media/avatars/user-1/photo.jpg')).toBe('avatars/user-1/photo.jpg');
    expect(mediaKeyFromUrl('https://immitrip.com/media/avatars/user-1/photo.jpg'))
      .toBe('avatars/user-1/photo.jpg');
  });

  it('decodes each path segment the way the Worker encoded it', () => {
    expect(mediaKeyFromUrl('/media/avatars/user-1/my%20photo%20(1).jpg'))
      .toBe('avatars/user-1/my photo (1).jpg');
  });

  it('returns null for anything that is not our public media', () => {
    expect(mediaKeyFromUrl('https://picsum.photos/seed/user-1/200/200')).toBeNull();
    expect(mediaKeyFromUrl('https://immitrip.com/private/journey/user-1/doc.pdf?exp=1&sig=x')).toBeNull();
    expect(mediaKeyFromUrl('')).toBeNull();
    expect(mediaKeyFromUrl(null)).toBeNull();
  });
});