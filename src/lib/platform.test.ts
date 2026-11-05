import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SITE_ORIGIN,
  NATIVE_BUILD,
  isNativeApp,
  mediaSrc,
  platformUrl,
  resolveMediaSrc,
  resolvePlatformUrl,
  resolveSiteOrigin,
  resolveSocketUrl,
  siteOriginFromEnv,
} from './platform';

const SITE = 'https://immitrip.com';

describe('the web build', () => {
  it('is never the native app, whatever window carries', () => {
    expect(NATIVE_BUILD).toBe(false);
    (globalThis as { window?: unknown }).window = { Capacitor: { isNativePlatform: () => true } };
    try {
      expect(isNativeApp()).toBe(false);
      expect(platformUrl('/api/feed/page')).toBe('/api/feed/page');
      expect(mediaSrc('/media/avatars/a.jpg')).toBe('/media/avatars/a.jpg');
    } finally {
      delete (globalThis as { window?: unknown }).window;
    }
  });
});

describe('siteOriginFromEnv', () => {
  it('takes an https origin and nothing else', () => {
    expect(siteOriginFromEnv(undefined)).toBe(DEFAULT_SITE_ORIGIN);
    expect(siteOriginFromEnv('')).toBe(DEFAULT_SITE_ORIGIN);
    expect(siteOriginFromEnv('http://immitrip.com')).toBe(DEFAULT_SITE_ORIGIN);
    expect(siteOriginFromEnv('https://preview.immitrip.com/path')).toBe(DEFAULT_SITE_ORIGIN);
    expect(siteOriginFromEnv('javascript:alert(1)')).toBe(DEFAULT_SITE_ORIGIN);
    expect(siteOriginFromEnv('https://preview.immitrip.com/')).toBe('https://preview.immitrip.com');
    expect(siteOriginFromEnv(' https://immi7.pages.dev ')).toBe('https://immi7.pages.dev');
    expect(siteOriginFromEnv('https://localhost:8788')).toBe('https://localhost:8788');
  });
});

describe('resolvePlatformUrl', () => {
  it('leaves the web untouched', () => {
    expect(resolvePlatformUrl('/api/chat', false, SITE)).toBe('/api/chat');
    expect(resolvePlatformUrl('https://other.example/x', false, SITE)).toBe('https://other.example/x');
  });

  it('points the native app at the site for root-relative paths only', () => {
    expect(resolvePlatformUrl('/api/chat', true, SITE)).toBe('https://immitrip.com/api/chat');
    expect(resolvePlatformUrl('/geo/v1/maps/PT.json', true, SITE)).toBe('https://immitrip.com/geo/v1/maps/PT.json');
    expect(resolvePlatformUrl('/api/feed/page?cursor=1&n=20', true, SITE)).toBe('https://immitrip.com/api/feed/page?cursor=1&n=20');
    expect(resolvePlatformUrl('https://x.supabase.co/rest/v1/a', true, SITE)).toBe('https://x.supabase.co/rest/v1/a');
    expect(resolvePlatformUrl('//evil.example/x', true, SITE)).toBe('//evil.example/x');
    expect(resolvePlatformUrl('relative/path', true, SITE)).toBe('relative/path');
  });
});

describe('resolveSocketUrl', () => {
  it('uses the page host on the web and the site on the phone', () => {
    expect(resolveSocketUrl('/api/realtime/connect', false, { protocol: 'https:', host: 'immitrip.com' }, SITE)).toBe('wss://immitrip.com/api/realtime/connect');
    expect(resolveSocketUrl('/api/realtime/connect', false, { protocol: 'http:', host: 'localhost:5173' }, SITE)).toBe('ws://localhost:5173/api/realtime/connect');
    expect(resolveSocketUrl('/api/realtime/connect', true, { protocol: 'capacitor:', host: 'app.immitrip.com' }, SITE)).toBe('wss://immitrip.com/api/realtime/connect');
    expect(resolveSocketUrl('/api/realtime/connect', true, { protocol: 'https:', host: 'app.immitrip.com' }, 'https://preview.immitrip.com')).toBe('wss://preview.immitrip.com/api/realtime/connect');
  });
});

describe('resolveMediaSrc', () => {
  it('passes everything through on the web, and non-strings everywhere', () => {
    expect(resolveMediaSrc('/media/avatars/a.jpg', false, SITE)).toBe('/media/avatars/a.jpg');
    expect(resolveMediaSrc(null, true, SITE)).toBeNull();
    expect(resolveMediaSrc(undefined, true, SITE)).toBeUndefined();
  });

  it('on the phone sends stored and built paths to the site, keeps the bundle and absolute addresses', () => {
    expect(resolveMediaSrc('/media/avatars/a.jpg', true, SITE)).toBe('https://immitrip.com/media/avatars/a.jpg');
    expect(resolveMediaSrc('/covers/sea.webp', true, SITE)).toBe('https://immitrip.com/covers/sea.webp');
    expect(resolveMediaSrc('/private/docs/x.pdf?exp=1&sig=ab', true, SITE)).toBe('https://immitrip.com/private/docs/x.pdf?exp=1&sig=ab');
    expect(resolveMediaSrc('/shorts-media/1/v.mp4?exp=1&sig=ab', true, SITE)).toBe('https://immitrip.com/shorts-media/1/v.mp4?exp=1&sig=ab');
    expect(resolveMediaSrc('/assets/panfilo-abc123.webp', true, SITE)).toBe('/assets/panfilo-abc123.webp');
    expect(resolveMediaSrc('https://immi7.pages.dev/media/x.jpg', true, SITE)).toBe('https://immi7.pages.dev/media/x.jpg');
    expect(resolveMediaSrc('data:image/png;base64,AAAA', true, SITE)).toBe('data:image/png;base64,AAAA');
    expect(resolveMediaSrc('blob:capacitor://app.immitrip.com/uuid', true, SITE)).toBe('blob:capacitor://app.immitrip.com/uuid');
    expect(resolveMediaSrc('//cdn.example/x.jpg', true, SITE)).toBe('//cdn.example/x.jpg');
    expect(resolveMediaSrc('', true, SITE)).toBe('');
  });
});

describe('resolveSiteOrigin', () => {
  it('is the page on the web and the site on the phone', () => {
    expect(resolveSiteOrigin(false, 'https://immi7.pages.dev', SITE)).toBe('https://immi7.pages.dev');
    expect(resolveSiteOrigin(true, 'capacitor://app.immitrip.com', SITE)).toBe('https://immitrip.com');
  });
});
