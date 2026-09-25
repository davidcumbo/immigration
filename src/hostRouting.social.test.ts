// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://immitrip.com/" }
import { expect, it, vi } from 'vitest';

// Both surfaces are replaced by probes: the assertion is about WHICH module the entry loads.
const loaded = vi.hoisted(() => ({ social: 0, ads: 0 }));
vi.mock('./socialMain', () => { loaded.social += 1; return {}; });
vi.mock('./ads/main', () => { loaded.ads += 1; return { startAdsApp: () => undefined }; });

it('immitrip.com loads the HIMMIH social application and never the Ads Manager', async () => {
  await import('./main');
  await vi.waitFor(() => expect(loaded.social).toBe(1));
  expect(loaded.ads).toBe(0);
});
