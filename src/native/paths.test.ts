import { describe, expect, it } from 'vitest';
import { screenPath, sitePathFromUrl } from './paths';

describe('sitePathFromUrl', () => {
  it('turns a link to the site into a path of the app', () => {
    expect(sitePathFromUrl('https://immitrip.com/post/123')).toBe('/post/123');
    expect(sitePathFromUrl('https://www.immitrip.com/countries/PT?tab=comunidade#groups')).toBe('/countries/PT?tab=comunidade#groups');
    expect(sitePathFromUrl('https://immitrip.com')).toBe('/');
    expect(sitePathFromUrl('https://immitrip.com/')).toBe('/');
  });

  it('accepts a preview site only when told so', () => {
    expect(sitePathFromUrl('https://preview.immitrip.com/post/1')).toBeNull();
    expect(sitePathFromUrl('https://preview.immitrip.com/post/1', 'https://preview.immitrip.com')).toBe('/post/1');
  });

  it('refuses what is not a screen of the app', () => {
    for (const value of [
      'https://evil.example/post/1',
      'https://immitrip.com.evil.example/post/1',
      'http://immitrip.com/post/1',
      'https://user:pw@immitrip.com/post/1',
      'https://immitrip.com/api/feed/page',
      'https://immitrip.com/media/avatars/x.jpg',
      'https://immitrip.com/private/docs/x.pdf?exp=1&sig=2',
      'https://immitrip.com/auth/callback#access_token=x',
      'https://immitrip.com/ads-sso?challenge=x',
      'https://immitrip.com/business-sso',
      'https://immitrip.com/.well-known/apple-app-site-association',
      'javascript:alert(1)',
      'not a url',
      '',
      `https://immitrip.com/${'a'.repeat(2100)}`,
    ]) {
      expect(sitePathFromUrl(value), value).toBeNull();
    }
  });
});

describe('screenPath', () => {
  it('keeps a stored path to the app\'s screens and nothing else', () => {
    expect(screenPath('/notifications')).toBe('/notifications');
    expect(screenPath('/messages?type=admin')).toBe('/messages?type=admin');
    expect(screenPath('//evil.example/x')).toBeNull();
    expect(screenPath('https://immitrip.com/post/1')).toBeNull();
    expect(screenPath('/api/x')).toBeNull();
    expect(screenPath('/auth/callback')).toBeNull();
    expect(screenPath(42)).toBeNull();
    expect(screenPath(null)).toBeNull();
  });
});
