import { describe, expect, it } from 'vitest';
import { stablePublicMediaUrl } from './storage';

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