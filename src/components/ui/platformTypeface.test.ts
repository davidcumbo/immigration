import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The platform UI face is Instagram-like: the device system stack (SF Pro / Segoe / Roboto),
 * never Inter or a random ui-sans-serif drift (owner, 2026-11-10).
 */
const root = resolve(__dirname, '../..');
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');

const IG_MARKERS = ['SF Pro Text', 'Segoe UI', 'Roboto', 'Helvetica Neue'];

describe('platform typeface', () => {
  it('keeps the same Instagram-like stack on social, Business and Ads', () => {
    const social = read('index.css');
    const biz = read('business/business.css');
    const ads = read('ads/ads.css');
    expect(social).toMatch(/--font-sans:\s*-apple-system,\s*BlinkMacSystemFont,\s*"SF Pro Text"/);
    for (const css of [social, biz, ads]) {
      for (const marker of IG_MARKERS) expect(css, marker).toContain(marker);
      expect(css).not.toMatch(/--font-(?:sans|biz|ads):[^;]*\bInter\b/);
    }
    expect(biz).toMatch(/--font-biz:\s*-apple-system/);
    expect(ads).toMatch(/--font-ads:\s*-apple-system/);
  });

  it('does not reintroduce Inter or a separate Display face on profile / messages chrome', () => {
    const profile = read('components/contactProfile.css');
    const messages = read('pages/messagesIos.css');
    expect(profile).toMatch(/font-family:\s*var\(--font-sans\)/);
    expect(profile).not.toMatch(/SF Pro Display/);
    const imsgFont = messages.match(/--imsg-font:\s*([^;]+);/)?.[1] ?? '';
    expect(imsgFont).toContain('SF Pro Text');
    expect(imsgFont).not.toMatch(/\bInter\b/);
  });

  it('keeps primary control labels at 14px (pills and chips)', () => {
    const surface = read('components/ui/surface.css');
    expect(surface).toMatch(/body \.ui-pill \{[\s\S]*?font-size:\s*calc\(14px/);
    expect(surface).toMatch(/body \.ui-chip \{[\s\S]*?font-size:\s*calc\(14px/);
  });
});
