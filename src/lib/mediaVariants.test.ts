import { describe, expect, it } from 'vitest';
import {
  isVariantCapableMedia,
  mediaBlurhashUrl,
  mediaCardAvifUrl,
  mediaFeedAvifUrl,
  mediaMediumAvifUrl,
  mediaMediumWebpUrl,
  mediaThumbAvifUrl,
  mediaThumbWebpUrl,
} from './mediaVariants';

describe('mediaVariants', () => {
  it('rewrites /media keys to sibling delivery paths', () => {
    const canonical = '/media/avatars/u1/abc.webp';
    expect(isVariantCapableMedia(canonical)).toBe(true);
    expect(mediaThumbAvifUrl(canonical)).toBe('/media/avatars/u1/abc.w150.avif');
    expect(mediaThumbWebpUrl(canonical)).toBe('/media/avatars/u1/abc.w150.webp');
    expect(mediaMediumAvifUrl(canonical)).toBe('/media/avatars/u1/abc.w800.avif');
    expect(mediaMediumWebpUrl(canonical)).toBe('/media/avatars/u1/abc.w800.webp');
    expect(mediaCardAvifUrl(canonical)).toBe('/media/avatars/u1/abc.w400.avif');
    expect(mediaFeedAvifUrl(canonical)).toBe('/media/avatars/u1/abc.w1080.avif');
    expect(mediaBlurhashUrl(canonical)).toBe('/media/avatars/u1/abc.blurhash');
  });

  it('leaves external / non-media URLs alone', () => {
    expect(isVariantCapableMedia('https://picsum.photos/200')).toBe(false);
    expect(mediaMediumAvifUrl('https://picsum.photos/200')).toBeNull();
    expect(mediaBlurhashUrl('/canvas/foo.webp')).toBeNull();
  });
});
