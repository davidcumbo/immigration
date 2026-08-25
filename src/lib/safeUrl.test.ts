// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import {
  openSafeExternalUrl,
  safeContactHref,
  safeExternalHref,
  safeHref,
  safeHttpsHref,
  safeInstagramHref,
  safeWhatsAppHref,
} from './safeUrl';

describe('safeHref', () => {
  it.each([
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    '//attacker.example/path',
    'https://user:password@example.com',
    'https://example.com/\u202Eevil',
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
    expect(safeWhatsAppHref('+244 900-000-000')).toBe('https://wa.me/244900000000');
    expect(safeWhatsAppHref('1javascript:alert(1)')).toBeUndefined();
    expect(safeInstagramHref('@valid.name')).toBe('https://www.instagram.com/valid.name/');
    expect(safeInstagramHref('../attacker')).toBeUndefined();
  });
});

describe('openSafeExternalUrl', () => {
  it('opens a validated URL without opener access', () => {
    const opened = { opener: window } as Window;
    const spy = vi.spyOn(window, 'open').mockReturnValue(opened);
    expect(openSafeExternalUrl('https://example.com')).toBe(true);
    expect(spy).toHaveBeenCalledWith('https://example.com/', '_blank', 'noopener,noreferrer');
    expect(opened.opener).toBeNull();
    spy.mockRestore();
  });

  it('does not call window.open for an unsafe URL', () => {
    const spy = vi.spyOn(window, 'open');
    expect(openSafeExternalUrl('javascript:alert(1)')).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
