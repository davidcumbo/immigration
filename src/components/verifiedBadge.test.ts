import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * The verification seal: one mark everywhere, and on the profile avatar the same place and
 * proportion at every width (owner, 2026-10-06: "Os selos devem ser profissionais e deve se
 * alinhar bem ao avatar do perfil do especialista de forma consistente no telemóvel e
 * computador").
 */
const PROFILE_CSS = readSource('src/components/contactProfile.css');
const SEAL_CSS = readSource('src/components/verifiedBadge.css');
const HEADER = readSource('src/components/ContactProfileHeader.tsx');

function rule(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, selector).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

describe('the seal on the profile avatar', () => {
  const seal = rule(PROFILE_CSS, '.contact-profile-verified');

  it('its centre sits on the avatar circle at 45° — 50% + 50%·cos 45° on both axes', () => {
    const offset = 50 + 50 * Math.cos(Math.PI / 4);
    expect(seal).toContain(`left: ${offset.toFixed(3)}%;`);
    expect(seal).toContain(`top: ${offset.toFixed(3)}%;`);
    expect(seal).toContain('transform: translate(-50%, -50%);');
  });

  it('it is a fixed share of the avatar, not a fixed size, so 390px and 1280px look alike', () => {
    expect(seal).toMatch(/width: \d+%;/);
    expect(seal).toMatch(/height: \d+%;/);
    expect(seal).not.toMatch(/(right|bottom): \d+px/);
    expect(seal).not.toMatch(/width: \d+px/);
  });

  it('the avatar it sits on is a square that scales (the percentages resolve against it)', () => {
    const avatar = rule(PROFILE_CSS, '.contact-profile-avatar');
    expect(avatar).toContain('position: relative;');
    expect(avatar).toMatch(/width: clamp\(/);
    expect(avatar).toMatch(/height: clamp\(/);
  });

  it('the header draws the shared seal, outlined to lift it off the photo, grey until verified, with a spoken label', () => {
    expect(HEADER).toContain('const sealMark = seal && <span className="contact-profile-verified"><VerifiedBadge ring unverified={!seal.verified} label={seal.label} /></span>;');
  });

  // The owner, 2026-10-24: "os perfis de especialista devem sempre ter o símbolo de verificação
  // por padrão, mas de cor cinza, quando ainda não verificado".
  it('the profile — a member\'s and a specialist\'s, one page — seals a verified profile in blue, a listed specialist in grey, and a member not at all', () => {
    const page = readSource('src/pages/ProfilePage.tsx');
    expect(page).toContain('seal={profileSeal}');
    const decision = page.slice(page.indexOf('const profileSeal = '), page.indexOf('const rowActions = '));
    expect(decision).toContain("profile.role === 'admin' || specialist?.is_verified\n    ? { verified: true, label: t('verified') || 'Verificado' }");
    expect(decision).toContain(": isSpecialist\n      ? { verified: false, label: t('notVerifiedYet') || 'Ainda não verificado' }\n      : undefined;");
  });
});

describe('the seal itself', () => {
  it('HIMMIH blue with a black, heavy check (AGENTS.md); no glow, no gradient', () => {
    expect(rule(SEAL_CSS, '.verified-badge-seal')).toContain('fill: #1d9bf0;');
    const check = rule(SEAL_CSS, '.verified-badge-check');
    expect(check).toContain('stroke: #000000;');
    expect(Number(check.match(/stroke-width: ([\d.]+);/)?.[1])).toBeGreaterThanOrEqual(2.4);
    // The rules only: the file's own comment says "no gradient".
    expect(SEAL_CSS.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/gradient|drop-shadow|box-shadow|filter:/);
  });

  it('the same seal in the platform\'s secondary grey until HIMMIH verifies the specialist, the check still black', () => {
    expect(rule(SEAL_CSS, '.verified-badge--unverified .verified-badge-seal')).toContain('fill: #818384;');
    expect(readSource('src/components/VerifiedBadge.tsx')).toContain("unverified && 'verified-badge--unverified'");
  });
});

describe('one seal everywhere a verified page appears', () => {
  // Walk src/ (not the isolated Business and Ads bundles, which carry their own marks).
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!['business', 'ads', 'test'].includes(entry.name)) walk(full);
      } else if (/\.tsx$/.test(entry.name) && !/\.test\./.test(entry.name)) {
        files.push(full);
      }
    }
  };
  walk(path.resolve('src'));

  it('no verified specialist, post author or search result is drawn with another icon', () => {
    const offenders: string[] = [];
    for (const file of files) {
      const text = readSource(file);
      const pattern = /(is_verified|isVerified|\bverified)\s*&&\s*\(?\s*<(CheckCircle2|CheckCircle|BadgeCheck|ShieldCheck|Check)\b/g;
      // With what comes before the match, so the advertiser's own mark can be told apart.
      for (const match of text.matchAll(pattern)) {
        offenders.push(`${path.relative(process.cwd(), file)}: ${text.slice(Math.max(0, (match.index ?? 0) - 24), (match.index ?? 0) + match[0].length)}`);
      }
    }
    // The advertiser's mark belongs to HIMMIH Ads' own verification, not this one.
    expect(offenders.filter((line) => !/advertiser/.test(line))).toEqual([]);
  });
});
