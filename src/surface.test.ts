import { describe, expect, it, vi } from 'vitest';
import { ADS_HOSTNAME_LIST, loadSurface, surfaceForHostname } from './surface';

describe('surfaceForHostname', () => {
  it('selects HIMMIH Ads only on the exact Ads hostnames', () => {
    for (const host of ADS_HOSTNAME_LIST) expect(surfaceForHostname(host)).toBe('ads');
    expect(surfaceForHostname('ADS.IMMITRIP.COM')).toBe('ads');
  });

  it('keeps every other host on HIMMIH social, exactly as before', () => {
    for (const host of [
      'immitrip.com', 'www.immitrip.com', 'immi7.pages.dev', 'abc123.immi7.pages.dev', 'localhost', '127.0.0.1',
      // Look-alikes must never select Ads.
      'ads.immitrip.com.evil.example', 'evil-ads.immitrip.com', 'xads.immitrip.com', 'ads-immitrip.com', 'ads.immitrip.co', '',
    ]) {
      expect(surfaceForHostname(host)).toBe('social');
    }
  });
});

describe('loadSurface', () => {
  it('requests only the chosen surface — the other module graph is never loaded', async () => {
    const social = vi.fn(async () => 'social');
    const ads = vi.fn(async () => 'ads');
    await expect(loadSurface('ads', { social, ads })).resolves.toBe('ads');
    expect(ads).toHaveBeenCalledTimes(1);
    expect(social).not.toHaveBeenCalled();

    ads.mockClear();
    await expect(loadSurface('social', { social, ads })).resolves.toBe('social');
    expect(social).toHaveBeenCalledTimes(1);
    expect(ads).not.toHaveBeenCalled();
  });
});
