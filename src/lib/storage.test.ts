import { describe, expect, it } from 'vitest';
import { mediaKeyFromUrl, stablePublicMediaUrl } from './storage';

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