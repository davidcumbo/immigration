import { describe, expect, it } from 'vitest';
import { TRUSTED_CHECKOUT_HOSTS, trustedCheckoutHref } from './trustedCheckout';

describe('TRUSTED_CHECKOUT_HOSTS', () => {
  it('is the HandyPay checkout and the two Stripe hosts HandyPay may delegate to, nothing else', () => {
    expect([...TRUSTED_CHECKOUT_HOSTS]).toEqual(['checkout.handypay.me', 'checkout.stripe.com', 'buy.stripe.com']);
  });

  it('holds only lower-case bare hostnames, because they are compared as written', () => {
    for (const host of TRUSTED_CHECKOUT_HOSTS) expect(host).toMatch(/^[a-z0-9]+(?:\.[a-z0-9]+)+$/);
  });
});

describe('trustedCheckoutHref', () => {
  describe('accepts an https URL on a trusted host', () => {
    it.each([
      ['https://checkout.handypay.me/c/pay/cs_test_abc123', 'https://checkout.handypay.me/c/pay/cs_test_abc123'],
      ['https://checkout.stripe.com/c/pay/cs_live_abc123#fidkdWxOYHwnPyd1blpxYHZxWjA0', 'https://checkout.stripe.com/c/pay/cs_live_abc123#fidkdWxOYHwnPyd1blpxYHZxWjA0'],
      ['https://buy.stripe.com/test_8wMcN4gQ1', 'https://buy.stripe.com/test_8wMcN4gQ1'],
      ['https://checkout.handypay.me/manage/sub_abc123?return=1', 'https://checkout.handypay.me/manage/sub_abc123?return=1'],
      // The canonical form comes from the shared validator: a bare host gains its "/".
      ['https://checkout.handypay.me', 'https://checkout.handypay.me/'],
    ])('%s', (input, expected) => {
      expect(trustedCheckoutHref(input)).toBe(expected);
    });
  });

  describe('refuses a trusted-looking host that is not the host', () => {
    it.each([
      ['userinfo naming a trusted host in front of another', 'https://checkout.handypay.me@evil.com/'],
      ['userinfo with a password', 'https://checkout.handypay.me:secret@evil.com/'],
      ['userinfo in front of the trusted host itself', 'https://evil.com@checkout.handypay.me/'],
      ['empty userinfo', 'https://@checkout.handypay.me/'],
      ['an explicit port', 'https://checkout.handypay.me:8443/'],
      ['an explicit default port', 'https://checkout.handypay.me:443/'],
      ['an empty port', 'https://checkout.handypay.me:/'],
      ['a trailing dot', 'https://checkout.handypay.me./'],
      ['a look-alike suffix', 'https://checkout.handypay.me.evil.com/'],
      ['a look-alike suffix with a path that repeats the host', 'https://checkout.handypay.me.evil.com/checkout.handypay.me'],
      ['a look-alike prefix', 'https://evilcheckout.handypay.me/'],
      ['a look-alike sibling', 'https://checkout-handypay.me/'],
      ['a look-alike with the dot dropped', 'https://checkouthandypay.me/'],
      ['another subdomain of a trusted domain', 'https://evil.handypay.me/'],
      ['a sub-subdomain', 'https://x.checkout.handypay.me/'],
      ['the bare domain', 'https://handypay.me/'],
      ['a different top-level domain', 'https://checkout.handypay.com/'],
      ['an unrelated stripe host', 'https://dashboard.stripe.com/'],
      ['the host only in the path', 'https://evil.com/checkout.handypay.me'],
      ['the host only in the query', 'https://evil.com/?u=https://checkout.handypay.me/'],
      ['the host only in the fragment', 'https://evil.com/#checkout.handypay.me'],
      ['an IPv4 address', 'https://203.0.113.9/'],
      ['an IPv6 address', 'https://[2001:db8::1]/'],
      ['a lookalike with a Cyrillic letter', 'https://checkout.handypаy.me/'],
      ['an IDN-encoded lookalike', 'https://xn--checkout-handypy-3nf.me/'],
      ['a percent-encoded dot', 'https://checkout.handypay%2Eme/'],
      ['a percent-encoded slash in the authority', 'https://checkout.handypay.me%2F@evil.com/'],
      ['a percent-encoded at sign', 'https://checkout.handypay.me%40evil.com/'],
    ])('%s', (_label, input) => {
      expect(trustedCheckoutHref(input)).toBeUndefined();
    });
  });

  describe('compares the host exactly as written: lower case only', () => {
    it.each([
      ['an upper-case host', 'https://CHECKOUT.HANDYPAY.ME/'],
      ['a mixed-case host', 'https://Checkout.HandyPay.me/c/pay/cs_test_abc123'],
      ['one capital letter', 'https://checkout.handypay.mE/'],
      ['a mixed-case Stripe host', 'https://Buy.Stripe.com/test_8wMcN4gQ1'],
      ['an upper-case scheme', 'HTTPS://checkout.handypay.me/'],
      ['a mixed-case scheme', 'hTTps://checkout.handypay.me/'],
    ])('%s', (_label, input) => {
      expect(trustedCheckoutHref(input)).toBeUndefined();
    });
  });

  describe('refuses what is not https', () => {
    it.each([
      ['http', 'http://checkout.handypay.me/c/pay/x'],
      ['a protocol-relative URL', '//checkout.handypay.me/c/pay/x'],
      ['a scheme-relative path', '/c/pay/x'],
      ['a bare host', 'checkout.handypay.me/c/pay/x'],
      ['javascript:', 'javascript:alert(1)'],
      ['javascript: naming the host', 'javascript://checkout.handypay.me/%0Aalert(1)'],
      ['a data URL', 'data:text/html,<script>alert(1)</script>'],
      ['ftp', 'ftp://checkout.handypay.me/'],
      ['wss', 'wss://checkout.handypay.me/'],
      ['mailto', 'mailto:checkout.handypay.me@evil.com'],
      ['a single slash', 'https:/checkout.handypay.me/'],
      ['no slashes', 'https:checkout.handypay.me/'],
      ['three slashes', 'https:///checkout.handypay.me/'],
      ['a backslash after the scheme', 'https:\\\\checkout.handypay.me\\'],
      ['a mailto-style scheme with the host after it', 'https://:@checkout.handypay.me/'],
      ['an empty string', ''],
      ['just the scheme', 'https://'],
    ])('%s', (_label, input) => {
      expect(trustedCheckoutHref(input)).toBeUndefined();
    });
  });

  describe('refuses whitespace and control characters, anywhere', () => {
    it.each([
      ['a leading space', ' https://checkout.handypay.me/'],
      ['a trailing space', 'https://checkout.handypay.me/ '],
      ['a trailing newline', 'https://checkout.handypay.me/\n'],
      ['a leading newline', '\nhttps://checkout.handypay.me/'],
      ['a tab in the host', 'https://checkout.handypay.\tme/'],
      ['a newline in the host', 'https://checkout.handypay.me\n.evil.com/'],
      ['a carriage return and line feed in the path', 'https://checkout.handypay.me/a\r\nSet-Cookie: x=1'],
      ['a space in the path', 'https://checkout.handypay.me/a b'],
      ['a no-break space', 'https://checkout.handypay.me/a b'],
      ['an ideographic space', 'https://checkout.handypay.me/a　b'],
      ['a NUL', 'https://checkout.handypay.me/\u0000'],
      ['an escape character', 'https://checkout.handypay.me/\u001b[31m'],
      ['a DEL', 'https://checkout.handypay.me/\u007f'],
      ['a C1 control', 'https://checkout.handypay.me/\u0085'],
      ['a bidirectional override', 'https://checkout.handypay.me/‮gpj.exe'],
      ['a bidirectional isolate', 'https://checkout.handypay.me/⁦x'],
    ])('%s', (_label, input) => {
      expect(trustedCheckoutHref(input)).toBeUndefined();
    });
  });

  describe('refuses backslashes', () => {
    it.each([
      ['a backslash in the path', 'https://checkout.handypay.me/a\\b'],
      ['a backslash that browsers read as a slash', 'https://checkout.handypay.me\\@evil.com/'],
      ['a backslash before the host', 'https://\\checkout.handypay.me/'],
    ])('%s', (_label, input) => {
      expect(trustedCheckoutHref(input)).toBeUndefined();
    });
  });

  it('refuses a URL longer than the shared validator allows', () => {
    expect(trustedCheckoutHref(`https://checkout.handypay.me/${'a'.repeat(2030)}`)).toBeUndefined();
    expect(trustedCheckoutHref(`https://checkout.handypay.me/${'a'.repeat(2000)}`)).toBeDefined();
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['a number', 443],
    ['a boolean', true],
    ['an object', { href: 'https://checkout.handypay.me/' }],
    ['an array', ['https://checkout.handypay.me/']],
    ['a URL object', new URL('https://checkout.handypay.me/')],
    ['a String object', new String('https://checkout.handypay.me/')],
  ])('refuses %s: only a string is a URL here', (_label, value) => {
    expect(trustedCheckoutHref(value)).toBeUndefined();
  });

  it('answers in one pass for a hostile megabyte', () => {
    const started = performance.now();
    expect(trustedCheckoutHref(`https://${'a'.repeat(1_000_000)}/`)).toBeUndefined();
    expect(trustedCheckoutHref(`https://checkout.handypay.me/${'a'.repeat(1_000_000)}`)).toBeUndefined();
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
