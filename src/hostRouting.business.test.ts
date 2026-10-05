// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://business.immitrip.com/members" }
import { expect, it, vi } from 'vitest';

const loaded = vi.hoisted(() => ({ social: 0, ads: 0, business: 0, started: 0 }));
vi.mock('./socialMain', () => { loaded.social += 1; return {}; });
vi.mock('./ads/main', () => { loaded.ads += 1; return { startAdsApp: () => undefined }; });
vi.mock('./business/main', () => { loaded.business += 1; return { startBusinessApp: () => { loaded.started += 1; } }; });

it('business.immitrip.com loads only HIMMIH Business — neither the social shell nor Ads Manager', async () => {
  await import('./main');
  await vi.waitFor(() => expect(loaded.started).toBe(1));
  expect(loaded.business).toBe(1);
  expect(loaded.social).toBe(0);
  expect(loaded.ads).toBe(0);
});
