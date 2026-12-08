import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Platform UI face: Inter only (self-hosted WOFF2 variable, weights 400–700).
 * Tokens live in src/lib/typography/tokens.css; entries call loadPlatformFonts().
 */
const root = resolve(__dirname, '../..');
const read = (rel: string) => readFileSync(resolve(root, rel), 'utf8');

describe('platform typeface', () => {
  it('keeps Inter as the only explicit face on social, Business and Ads', () => {
    const tokens = read('lib/typography/tokens.css');
    const social = read('index.css');
    const biz = read('business/business.css');
    const ads = read('ads/ads.css');
    expect(tokens).toMatch(/--font-inter:\s*"Inter"/);
    expect(tokens).toMatch(/--font-body:\s*var\(--font-inter\)/);
    expect(tokens).toMatch(/--font-display:\s*var\(--font-inter\)/);
    expect(tokens).toMatch(/--font-wordmark:\s*var\(--font-inter\)/);
    expect(social).toMatch(/--font-body:\s*var\(--font-inter\)/);
    expect(social).toMatch(/--font-sans:\s*var\(--font-body\)/);
    expect(social).toMatch(/--font-display:\s*var\(--font-inter\)/);
    expect(social).toMatch(/--font-wordmark:\s*var\(--font-inter\)/);
    expect(biz).toMatch(/--font-biz:\s*var\(--font-inter\)/);
    expect(ads).toMatch(/--font-ads:\s*var\(--font-inter\)/);
    for (const css of [tokens, social, biz, ads]) {
      expect(css).not.toMatch(/\bManrope\b/);
      expect(css).not.toMatch(/\bSora\b/);
      expect(css).not.toMatch(/Grand Hotel/);
      expect(css).not.toMatch(/\bNewsreader\b/);
      expect(css).not.toMatch(/\bRoboto\b/);
      expect(css).not.toMatch(/\bArial\b/);
    }
  });

  it('ships Inter via tokens.css and keeps the platform font helper call sites', () => {
    const helper = read('lib/platformFonts.ts');
    expect(helper).toContain('loadPlatformFonts');
    expect(helper).not.toContain('fonts.googleapis.com');
    expect(helper).not.toContain('family=Manrope');
    expect(read('socialMain.tsx')).toContain('loadPlatformFonts()');
    expect(read('ads/main.tsx')).toContain('loadPlatformFonts()');
    expect(read('business/main.tsx')).toContain('loadPlatformFonts()');
    expect(read('console/entry.tsx')).toContain('loadPlatformFonts()');
    const tokens = read('lib/typography/tokens.css');
    expect(tokens).toMatch(/@font-face[\s\S]*font-family:\s*"Inter"/);
    expect(tokens).toMatch(/font-display:\s*swap/);
    expect(tokens).toMatch(/url\("\.\/InterVariable\.woff2"\)/);
    expect(tokens).toMatch(/font-weight:\s*400 700/);
    expect(existsSync(resolve(root, 'lib/typography/InterVariable.woff2'))).toBe(true);
    const face = readFileSync(resolve(root, '../public/fonts/inter/inter.css'), 'utf8');
    expect(face).toMatch(/InterVariable\.woff2/);
    expect(face).toMatch(/tokens\.css/);
  });

  it('keeps the header and boot splash platform name on Inter', () => {
    const nav = read('components/Navigation.tsx');
    const social = read('index.css');
    const splash = readFileSync(resolve(root, '../index.html'), 'utf8');
    const splashFace = splash.match(/#boot-splash p \{([^}]+)\}/)?.[1] ?? '';
    expect(nav).toMatch(/platform-name[^>]*>HIMMIH TRIP</);
    expect(nav).not.toMatch(/font-wordmark[^>]*>HIMMIH TRIP</);
    expect(social).toMatch(/\.platform-name \{[\s\S]*?var\(--font-sans\)/);
    expect(splashFace).toMatch(/\bInter\b/);
    expect(splashFace).not.toContain('Grand Hotel');
    expect(splashFace).not.toContain('Manrope');
    expect(splashFace).not.toContain('-apple-system');
  });

  it('keeps profile / messages chrome on Inter via --font-sans', () => {
    const profile = read('components/contactProfile.css');
    const messages = read('pages/messagesIos.css');
    expect(profile).toMatch(/font-family:\s*var\(--font-sans\)/);
    expect(profile).not.toMatch(/SF Pro Display/);
    const imsgFont = messages.match(/--imsg-font:\s*([^;]+);/)?.[1] ?? '';
    expect(imsgFont).toMatch(/--font-inter|Inter/);
    expect(imsgFont).not.toMatch(/\bManrope\b/);
  });

  it('keeps primary control labels on the button role (14px / ≥600)', () => {
    const surface = read('components/ui/surface.css');
    expect(surface).toMatch(/body \.ui-pill \{[\s\S]*?font-size:\s*calc\(var\(--type-button-size/);
    expect(surface).toMatch(/body \.ui-chip \{[\s\S]*?font-size:\s*calc\(var\(--type-button-size/);
    expect(surface).toMatch(/body \.ui-pill \{[\s\S]*?font-weight:\s*700/);
  });

  it('keeps the platform reading scale at 16px body / 14px secondary / 12px meta', () => {
    const social = read('index.css');
    expect(social).toMatch(/--text-base:\s*calc\(1rem \* var\(--a11y-text, 1\)\)/);
    expect(social).toMatch(/--text-sm:\s*calc\(0\.875rem \* var\(--a11y-text, 1\)\)/);
    expect(social).toMatch(/--text-xs:\s*calc\(0\.75rem \* var\(--a11y-text, 1\)\)/);
    expect(social).toMatch(/--text-xl:\s*calc\(1\.25rem \* var\(--a11y-text, 1\)\)/);
    const tokens = read('lib/typography/tokens.css');
    expect(tokens).toMatch(/--type-body-size:\s*16/);
    expect(tokens).toMatch(/--type-body-secondary-size:\s*14/);
    expect(tokens).toMatch(/--type-meta-size:\s*12/);
    expect(tokens).toMatch(/--type-page-title-size:\s*28/);
  });

  it('maps tabs to normal idle / bold active', () => {
    const surface = read('components/ui/surface.css');
    expect(surface).toMatch(/body \.ui-tabstrip > \.ui-chip \{[^}]*font-weight:\s*400/);
    expect(surface).toMatch(/body \.ui-tabstrip > \.ui-chip\[aria-selected="true"\][\s\S]*?font-weight:\s*700/);
  });

  it('does not load a second editorial face', () => {
    const editorial = read('lib/editorialFont.ts');
    expect(editorial).not.toContain('fonts.googleapis.com');
    expect(editorial).not.toContain('Newsreader');
    expect(editorial).not.toContain('Caveat');
  });
});
