// Runs without a DOM on purpose: the validators name nothing of the browser, so the Worker imports
// them as they are (worker/mentoring/api.ts). The window.open half lives in openSafeExternalUrl.ts.
import { describe, expect, it } from 'vitest';
import {
  safeContactHref,
  safeExternalHref,
  safeHref,
  safeHttpsHref,
  socialHandleHref,
  safeMediaSrc,
  messagingNumberHref,
} from './safeUrl';

describe('safeMediaSrc: the one rule for a picture the platform loads', () => {
  it('takes an https URL or a path under /media/ on this site', () => {
    expect(safeMediaSrc('/media/avatars/ana.png')).toBe('/media/avatars/ana.png');
    expect(safeMediaSrc('  /media/business_profile_images/logo.webp ')).toBe('/media/business_profile_images/logo.webp');
    expect(safeMediaSrc('https://cdn.example.com/a.png')).toBe('https://cdn.example.com/a.png');
  });

  it('refuses everything else: other schemes, other paths, a climb out of /media/, broken input', () => {
    for (const value of [
      'http://cdn.example.com/a.png', 'javascript:alert(1)', 'data:image/png;base64,AAAA', '//evil.example/a.png',
      '/api/mentoring/join', '/media/../api/x', '/media/a/../../b.png', '/media/a\\b.png', 'https://u:p@example.com/a.png', '', null, 7,
    ]) {
      expect(safeMediaSrc(value), String(value)).toBeUndefined();
    }
  });

  it('judges the path the browser will request: percent-encoded dot segments climb out of /media/ too', () => {
    // The URL parser reads every one of these as "..": "/media/%2e%2e/api/x" requests /api/x.
    for (const value of [
      '/media/%2e%2e/api/x', '/media/%2E%2E/api/x', '/media/.%2e/api/x', '/media/.%2E/api/x',
      '/media/%2e./api/x', '/media/%2E./api/x', '/media/a/%2e%2e/%2e%2e/api/x', '/media/%2e%2e',
    ]) {
      expect(new URL(value, 'https://site.invalid').pathname.startsWith('/media/'), value).toBe(false);
      expect(safeMediaSrc(value), value).toBeUndefined();
    }
    // A single dot stays inside /media/, but no upload is stored under one: refused the same way.
    for (const value of ['/media/%2e/a.png', '/media/./a.png', '/media/../media/a.png']) {
      expect(safeMediaSrc(value), value).toBeUndefined();
    }
  });

  it('refuses the characters the URL parser rewrites or drops', () => {
    for (const value of ['/media/a\\..\\..\\api\\x', '/media/\t../api/x', '/media/.\n./api/x', '/media/a\r.png', '/media/a\u0000.png']) {
      expect(safeMediaSrc(value), JSON.stringify(value)).toBeUndefined();
    }
  });

  it('keeps ordinary stored paths, including encoded names and a query', () => {
    expect(safeMediaSrc('/media/avatars/jo%C3%A3o%20silva.png')).toBe('/media/avatars/jo%C3%A3o%20silva.png');
    expect(safeMediaSrc('/media/avatars/a..b.png')).toBe('/media/avatars/a..b.png');
    expect(safeMediaSrc('/media/avatars/a.png?v=2')).toBe('/media/avatars/a.png?v=2');
  });
});

describe('safeHref', () => {
  it.each([
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    '//attacker.example/path',
    'https://user:password@example.com',
    'https://example.com/‮evil',
    'https:\\attacker.example',
  ])('rejects hostile or ambiguous URL %s', (value) => {
    expect(safeHref(value, { allowRelative: true, allowContact: true })).toBeUndefined();
  });

  it('rejects excessively long URLs', () => {
    expect(safeExternalHref(`https://example.com/${'a'.repeat(2049)}`)).toBeUndefined();
  });

  it('accepts only explicit web URLs for external navigation', () => {
    expect(safeExternalHref('https://example.com/path?q=1')).toBe('https://example.com/path?q=1');
    expect(safeExternalHref('http://example.com')).toBe('http://example.com/');
    expect(safeHttpsHref('http://example.com')).toBeUndefined();
    expect(safeExternalHref('/internal')).toBeUndefined();
  });

  it('accepts constrained relative and contact links only when requested', () => {
    expect(safeHref('/settings', { allowRelative: true })).toBe('/settings');
    expect(safeContactHref('mailto:person@example.com')).toBe('mailto:person@example.com');
    expect(safeContactHref('tel:+244 900 000 000')).toBe('tel:+244 900 000 000');
    expect(safeContactHref('mailto:person@example.com?body=attack')).toBeUndefined();
  });

  it('constructs social links only from validated identifiers', () => {
    expect(messagingNumberHref('+244 900-000-000')).toBe('https://wa.me/244900000000');
    expect(messagingNumberHref('1javascript:alert(1)')).toBeUndefined();
    expect(socialHandleHref('@valid.name')).toBe('https://www.instagram.com/valid.name/');
    expect(socialHandleHref('../attacker')).toBeUndefined();
  });
});
