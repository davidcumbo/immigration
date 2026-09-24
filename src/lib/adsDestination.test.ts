import { describe, expect, it } from 'vitest';
import { adsDestinationHost } from './adsDestination';

// Same vectors as supabase/tests/ads_authorization.sql, which exercises the authoritative
// database function. If one side changes, both suites must agree.
const REJECTED = [
  'javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd', 'http://example-school.pt',
  'https://localhost/', 'https://127.0.0.1/', 'https://10.0.0.5/', 'https://192.168.1.1/x', 'https://169.254.169.254/latest',
  'https://[::1]/', 'https://0x7f.1/', 'https://2130706433/', 'https://user:pass@bank.example.org/', 'https://good.org@evil.org/',
  'https://metadata.google.internal/', 'https://intranet.corp/', 'https://good.org:8443/', 'https://no-dot/', 'https://a b.org/',
  'HTTPS://ok.org\\@evil.org', 'https://printer.local/', '', '   ', `https://${'a'.repeat(2050)}.org/`,
];

describe('adsDestinationHost', () => {
  it.each(REJECTED)('rejects %s', (url) => {
    expect(adsDestinationHost(url)).toBeNull();
  });

  it('accepts public https destinations and normalizes the host', () => {
    expect(adsDestinationHost('https://www.escola-lisboa.pt/cursos?utm_source=himmih')).toBe('www.escola-lisboa.pt');
    expect(adsDestinationHost('https://Example-Airline.com:443/book')).toBe('example-airline.com');
  });

  it('rejects non-strings', () => {
    expect(adsDestinationHost(undefined)).toBeNull();
    expect(adsDestinationHost({ href: 'https://x.org' })).toBeNull();
  });
});
