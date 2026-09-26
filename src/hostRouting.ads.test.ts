// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://ads.immitrip.com/campaigns" }
import { expect, it, vi } from 'vitest';

const loaded = vi.hoisted(() => ({ social: 0, ads: 0, started: 0 }));
vi.mock('./socialMain', () => { loaded.social += 1; return {}; });
vi.mock('./ads/main', () => { loaded.ads += 1; return { startAdsApp: () => { loaded.started += 1; } }; });

it('ads.immitrip.com loads only the Ads Manager — the social bootstrap is never evaluated', async () => {
  await import('./main');
  await vi.waitFor(() => expect(loaded.started).toBe(1));
  expect(loaded.ads).toBe(1);
  expect(loaded.social).toBe(0);
});
