// @vitest-environment jsdom
/**
 * Image compression — the policy, and the promise that it never makes an upload worse.
 * (The actual pixel work needs a real canvas and is verified in a real browser; jsdom has
 * none, which is exactly what the "falls back" cases below rely on.)
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  IMAGE_UPLOAD_TARGETS,
  compressImage,
  isCompressibleImage,
  planImageSize,
  prepareImageForUpload,
  renameForType,
} from './imageCompression';

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Vitest 4 / modern jsdom: createImageBitmap may hang on garbage bytes — force the fail path. */
function stubBrokenDecode() {
  vi.stubGlobal('createImageBitmap', vi.fn(async () => {
    throw new Error('decode failed');
  }));
  class BadImage {
    onload: (() => void) | null = null;
    onerror: ((err?: unknown) => void) | null = null;
    decoding = '';
    naturalWidth = 0;
    naturalHeight = 0;
    set src(_value: string) {
      queueMicrotask(() => this.onerror?.(new Error('decode failed')));
    }
  }
  vi.stubGlobal('Image', BadImage);
}

describe('planImageSize', () => {
  it('shrinks a camera photo to the target, keeping its shape', () => {
    expect(planImageSize(4032, 3024, 1600)).toEqual({ width: 1600, height: 1200, resized: true });
    expect(planImageSize(3024, 4032, 1600)).toEqual({ width: 1200, height: 1600, resized: true });
  });

  it('never enlarges a small image', () => {
    expect(planImageSize(640, 480, 1600)).toEqual({ width: 640, height: 480, resized: false });
  });

  it('survives a degenerate image', () => {
    expect(planImageSize(0, 0, 1600)).toEqual({ width: 0, height: 0, resized: false });
    expect(planImageSize(8000, 4, 1600).height).toBe(1);
  });
});

describe('isCompressibleImage', () => {
  it('covers what a phone or a browser hands over', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/avif', 'IMAGE/JPEG']) {
      expect(isCompressibleImage(type)).toBe(true);
    }
  });

  it('leaves animations and non-images alone', () => {
    // A canvas keeps one frame; turning a GIF into a still silently would be worse.
    expect(isCompressibleImage('image/gif')).toBe(false);
    expect(isCompressibleImage('application/pdf')).toBe(false);
    expect(isCompressibleImage('image/svg+xml')).toBe(false);
  });
});

describe('renameForType', () => {
  it('makes the extension follow the bytes', () => {
    expect(renameForType('IMG_2041.HEIC', 'image/webp')).toBe('IMG_2041.webp');
    expect(renameForType('photo.png', 'image/jpeg')).toBe('photo.jpg');
    expect(renameForType('upload', 'image/webp')).toBe('upload.webp');
  });

  it('leaves the name alone for a type it does not produce', () => {
    expect(renameForType('anim.gif', 'image/gif')).toBe('anim.gif');
  });
});

describe('targets stay under the server ceilings', () => {
  it('so an honestly compressed image is always accepted as-is', () => {
    // worker/imageProfile.ts IMAGE_PROFILES: standard 2048 px / 2 MB, document 2560 px / 4 MB.
    expect(IMAGE_UPLOAD_TARGETS.standard.maxSide).toBeLessThanOrEqual(2048);
    expect(IMAGE_UPLOAD_TARGETS.standard.maxBytes).toBeLessThan(2 * 1024 * 1024);
    expect(IMAGE_UPLOAD_TARGETS.document.maxSide).toBeLessThanOrEqual(2560);
    expect(IMAGE_UPLOAD_TARGETS.document.maxBytes).toBeLessThan(4 * 1024 * 1024);
    expect(IMAGE_UPLOAD_TARGETS.high.maxSide).toBeLessThanOrEqual(2048);
    expect(IMAGE_UPLOAD_TARGETS.high.maxBytes).toBeLessThan(2 * 1024 * 1024);
    expect(IMAGE_UPLOAD_TARGETS.metered.maxBytes).toBeLessThan(IMAGE_UPLOAD_TARGETS.standard.maxBytes);
  });
});

describe('never makes an upload worse', () => {
  it('returns the original when it cannot decode the image', async () => {
    stubBrokenDecode();
    const broken = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });
    await expect(compressImage(broken, IMAGE_UPLOAD_TARGETS.standard)).resolves.toBe(broken);
  });

  it('passes a GIF and a PDF straight through, name included', async () => {
    const gif = new Blob(['GIF89a'], { type: 'image/gif' });
    await expect(prepareImageForUpload(gif, 'anim.gif', 'standard')).resolves.toEqual({ file: gif, name: 'anim.gif' });
    const pdf = new Blob(['%PDF'], { type: 'application/pdf' });
    await expect(prepareImageForUpload(pdf, 'cv.pdf', 'document')).resolves.toEqual({ file: pdf, name: 'cv.pdf' });
  });

  it('keeps the original name when it kept the original file', async () => {
    stubBrokenDecode();
    const broken = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    await expect(prepareImageForUpload(broken, 'x.png', 'standard')).resolves.toEqual({ file: broken, name: 'x.png' });
  });
});
