import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The platform UI face is the device system stack (SF Pro / Segoe / Roboto),
 * never Inter or a random ui-sans-serif drift (owner, 2026-11-10).
 */
const root = resolve(__dirname, '../..');
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');

const SYSTEM_FACE = ['SF Pro Text', 'Segoe UI', 'Roboto', 'Helvetica Neue'];

describe('platform typeface', () => {
  it('keeps the same system stack on social, Business and Ads', () => {
    const social = read('index.css');
    const biz = read('business/business.css');
    const ads = read('ads/ads.css');
    expect(social).toMatch(/--font-sans:\s*-apple-system,\s*BlinkMacSystemFont,\s*"SF Pro Text"/);
    for (const css of [social, biz, ads]) {
      for (const marker of SYSTEM_FACE) expect(css, marker).toContain(marker);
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

  it('keeps primary control labels at 15px (pills and chips)', () => {
    const surface = read('components/ui/surface.css');
    expect(surface).toMatch(/body \.ui-pill \{[\s\S]*?font-size:\s*calc\(15px/);
    expect(surface).toMatch(/body \.ui-chip \{[\s\S]*?font-size:\s*calc\(15px/);
  });

  it('keeps the feed reading scale at 15px body / 13px meta', () => {
    const social = read('index.css');
    expect(social).toMatch(/\.text-base \{ font-size: calc\(0\.9375rem \* var\(--a11y-text, 1\)\)/);
    expect(social).toMatch(/\.text-sm \{ font-size: calc\(0\.8125rem \* var\(--a11y-text, 1\)\)/);
    expect(social).toMatch(/\.text-xl \{ font-size: calc\(clamp\(1\.125rem, 2\.9vw, 1\.25rem\)/);
  });
});
