import { describe, expect, it, vi } from 'vitest';
import { ADS_HOSTNAME_LIST, BUSINESS_HOSTNAME_LIST, loadSurface, surfaceForHostname } from './surface';

describe('surfaceForHostname', () => {
  it('selects HIMMIH Ads only on the exact Ads hostnames', () => {
    for (const host of ADS_HOSTNAME_LIST) expect(surfaceForHostname(host)).toBe('ads');
    expect(surfaceForHostname('ADS.IMMITRIP.COM')).toBe('ads');
  });

  it('selects HIMMIH Business only on the exact Business hostnames', () => {
    for (const host of BUSINESS_HOSTNAME_LIST) expect(surfaceForHostname(host)).toBe('business');
    expect(surfaceForHostname('BUSINESS.IMMITRIP.COM')).toBe('business');
  });

  it('keeps every other host on HIMMIH social, exactly as before', () => {
    for (const host of [
      'immitrip.com', 'www.immitrip.com', 'immi7.pages.dev', 'abc123.immi7.pages.dev', 'localhost', '127.0.0.1',
      // Look-alikes must never select Ads or Business.
      'ads.immitrip.com.evil.example', 'evil-ads.immitrip.com', 'xads.immitrip.com', 'ads-immitrip.com', 'ads.immitrip.co', '',
      'business.immitrip.com.evil.example', 'evil-business.immitrip.com', 'business-immitrip.com', 'business.immitrip.co',
    ]) {
      expect(surfaceForHostname(host)).toBe('social');
    }
  });
});

describe('loadSurface', () => {
  it('requests only the chosen surface — the other module graphs are never loaded', async () => {
    const loaders = { social: vi.fn(async () => 'social'), ads: vi.fn(async () => 'ads'), business: vi.fn(async () => 'business') };
    for (const surface of ['ads', 'business', 'social'] as const) {
      Object.values(loaders).forEach((fn) => fn.mockClear());
      await expect(loadSurface(surface, loaders)).resolves.toBe(surface);
      for (const [name, fn] of Object.entries(loaders)) expect(fn).toHaveBeenCalledTimes(name === surface ? 1 : 0);
    }
  });
});
