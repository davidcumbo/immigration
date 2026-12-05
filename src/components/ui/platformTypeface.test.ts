import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Platform UI faces: Manrope (body), Sora (display), Grand Hotel (wordmark).
 * Never Inter / Roboto / Arial as the primary face (owner, 2026-12-05).
 */
const root = resolve(__dirname, '../..');
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');

describe('platform typeface', () => {
  it('keeps Manrope body on social, Business and Ads', () => {
    const social = read('index.css');
    const biz = read('business/business.css');
    const ads = read('ads/ads.css');
    expect(social).toMatch(/--font-body:\s*"Manrope"/);
    expect(social).toMatch(/--font-sans:\s*var\(--font-body\)/);
    expect(social).toMatch(/--font-display:\s*"Sora"/);
    expect(social).toMatch(/--font-wordmark:\s*"Grand Hotel"/);
    expect(biz).toMatch(/--font-biz:\s*"Manrope"/);
    expect(ads).toMatch(/--font-ads:\s*"Manrope"/);
    for (const css of [social, biz, ads]) {
      expect(css).not.toMatch(/--font-(?:sans|body|biz|ads):\s*[^;]*\bInter\b/);
      expect(css).not.toMatch(/--font-(?:sans|body|biz|ads):\s*[^;]*\bRoboto\b/);
      expect(css).not.toMatch(/--font-(?:sans|body|biz|ads):\s*[^;]*\bArial\b/);
    }
  });

  it('loads Manrope / Sora / Grand Hotel from the platform font helper', () => {
    const helper = read('lib/platformFonts.ts');
    expect(helper).toContain('family=Manrope');
    expect(helper).toContain('family=Sora');
    expect(helper).toContain('family=Grand+Hotel');
    expect(helper).toContain('loadPlatformFonts');
    expect(read('socialMain.tsx')).toContain('loadPlatformFonts()');
    expect(read('ads/main.tsx')).toContain('loadPlatformFonts()');
    expect(read('business/main.tsx')).toContain('loadPlatformFonts()');
  });

  it('keeps the header and boot splash platform name on the prior system face', () => {
    const nav = read('components/Navigation.tsx');
    const social = read('index.css');
    const splash = readFileSync(resolve(root, '../index.html'), 'utf8');
    const splashFace = splash.match(/#boot-splash p \{([^}]+)\}/)?.[1] ?? '';
    expect(nav).toMatch(/platform-name[^>]*>HIMMIH TRIP</);
    expect(nav).not.toMatch(/font-wordmark[^>]*>HIMMIH TRIP</);
    expect(social).toMatch(/\.platform-name \{[\s\S]*?-apple-system/);
    expect(splashFace).toContain('-apple-system');
    expect(splashFace).not.toContain('Grand Hotel');
    expect(splashFace).not.toContain('Manrope');
  });

  it('does not reintroduce Inter on profile / messages chrome', () => {
    const profile = read('components/contactProfile.css');
    const messages = read('pages/messagesIos.css');
    expect(profile).toMatch(/font-family:\s*var\(--font-sans\)/);
    expect(profile).not.toMatch(/SF Pro Display/);
    const imsgFont = messages.match(/--imsg-font:\s*([^;]+);/)?.[1] ?? '';
    expect(imsgFont).toContain('Manrope');
    expect(imsgFont).not.toMatch(/\bInter\b/);
  });

  it('keeps primary control labels at 15px (pills and chips) with bold weight', () => {
    const surface = read('components/ui/surface.css');
    expect(surface).toMatch(/body \.ui-pill \{[\s\S]*?font-size:\s*calc\(15px/);
    expect(surface).toMatch(/body \.ui-chip \{[\s\S]*?font-size:\s*calc\(15px/);
    expect(surface).toMatch(/body \.ui-pill \{[\s\S]*?font-weight:\s*700/);
  });

  it('keeps the feed reading scale at 15px body / 13px meta / 10px micro', () => {
    const social = read('index.css');
    expect(social).toMatch(/\.text-base \{ font-size: calc\(0\.9375rem \* var\(--a11y-text, 1\)\)/);
    expect(social).toMatch(/\.text-sm \{ font-size: calc\(0\.8125rem \* var\(--a11y-text, 1\)\)/);
    expect(social).toMatch(/\.text-xs \{ font-size: calc\(0\.625rem \* var\(--a11y-text, 1\)\)/);
    expect(social).toMatch(/\.text-xl \{ font-size: calc\(clamp\(1\.125rem, 2\.9vw, 1\.25rem\)/);
  });

  it('maps tabs to normal idle / bold active', () => {
    const surface = read('components/ui/surface.css');
    expect(surface).toMatch(/body \.ui-tabstrip > \.ui-chip \{[^}]*font-weight:\s*400/);
    expect(surface).toMatch(/body \.ui-tabstrip > \.ui-chip\[aria-selected="true"\][\s\S]*?font-weight:\s*700/);
  });
});
