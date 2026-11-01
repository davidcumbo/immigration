import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';
import { navigateToCheckout } from './navigateToCheckout';

describe('navigateToCheckout', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('hands the trusted URL to assign, exactly as given, and says it went', () => {
    for (const url of ['https://checkout.handypay.me/c/abc?x=1', 'https://checkout.stripe.com/c/pay/cs_test_1#frag', 'https://buy.stripe.com/test_1']) {
      const assign = vi.fn();
      expect(navigateToCheckout(url, assign), url).toBe(true);
      expect(assign).toHaveBeenCalledExactlyOnceWith(url);
    }
  });

  it('refuses every URL the platform did not name, and then nothing happens', () => {
    for (const url of [
      'https://checkout.handypay.me@evil.com/',
      'https://checkout.handypay.me:443/',
      'https://checkout.handypay.me./',
      'https://checkout.handypay.me.evil.com/',
      'https://evilcheckout.handypay.me/',
      'https://CHECKOUT.handypay.me/',
      'http://checkout.handypay.me/',
      'javascript:alert(1)',
      '//checkout.handypay.me/',
      'https://checkout.handypay.me/\tx',
      'https://example.com/',
      '',
      undefined,
      null,
      42,
      { href: 'https://checkout.handypay.me/' },
    ]) {
      const assign = vi.fn();
      expect(navigateToCheckout(url, assign), String(url)).toBe(false);
      expect(assign, String(url)).not.toHaveBeenCalled();
    }
  });

  it('goes through window.location.assign when no assign is given', () => {
    const assign = vi.fn();
    vi.stubGlobal('window', { location: { assign } });
    expect(navigateToCheckout('https://checkout.handypay.me/c/1')).toBe(true);
    expect(assign).toHaveBeenCalledExactlyOnceWith('https://checkout.handypay.me/c/1');
    assign.mockClear();
    expect(navigateToCheckout('https://example.com/')).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });

  it('imports nothing but the host allowlist, so the Ads bundle can take it', () => {
    const imports = [...readSource('src/lib/navigateToCheckout.ts').matchAll(/^import\s[^;]*?from\s*['"]([^'"]+)['"]/gm)].map((m) => m[1]);
    expect(imports).toEqual(['./trustedCheckout']);
  });
});
