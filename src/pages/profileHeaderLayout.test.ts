import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const profileSource = fs.readFileSync(path.join(process.cwd(), 'src/pages/ProfilePage.tsx'), 'utf8');
const businessSource = fs.readFileSync(path.join(process.cwd(), 'src/components/BusinessPage.tsx'), 'utf8');
const identity = profileSource.slice(
  profileSource.indexOf('Instagram-inspired identity'),
  profileSource.indexOf('Compact community summary'),
);

describe('profile header layout', () => {
  // The user profile deliberately mirrors the specialist page (BusinessPage):
  // metrics sit beside the avatar on the top row, and the name/subtitle/bio
  // stack begins underneath it.
  it('puts the metrics row beside the avatar, then the name and subtitle below', () => {
    const metrics = identity.indexOf('userPosts?.length || 0');
    const name = identity.indexOf("profile.full_name || 'Utilizador'");
    const title = identity.indexOf("profile.platform_role === 'leader'");

    expect(metrics).toBeGreaterThan(-1);
    expect(name).toBeGreaterThan(metrics);
    expect(title).toBeGreaterThan(name);
  });

  it('uses relationship metrics instead of journey and repost counts in the profile header', () => {
    const metricsStart = identity.indexOf('grid min-w-0 flex-1 grid-cols-3');
    const metricsEnd = identity.indexOf('<div className="pt-3">', metricsStart);
    const metrics = identity.slice(metricsStart, metricsEnd);

    expect(metrics).toContain("setCompanionsSheet('accompanying')");
    expect(metrics).toContain('accompanyRel.accompanyingCount');
    expect(metrics).toContain("setCompanionsSheet('companions')");
    expect(metrics).toContain('accompanyRel.companionCount');
    expect(metrics).not.toContain("setActiveTab('journey')");
    expect(metrics).not.toContain("setActiveTab('reposts')");
  });

  it('uses the same avatar sizing, overlap and verification badge as the business page', () => {
    const sharedAvatarFragments = [
      'relative -mt-10 shrink-0 sm:-mt-12',
      'h-24 w-24 overflow-hidden rounded-full border-4 border-background bg-surface-2 sm:h-28 sm:w-28',
      // text-black -> text-accent-foreground: same rendered colour (--theme-accent-
      // foreground is #000000 in both themes), now the semantic token instead of a
      // hardcoded literal, on both pages identically.
      'absolute bottom-1 right-1 flex h-6 w-6 items-center justify-center rounded-full border-2 border-background bg-accent text-accent-foreground',
      '<Check size={14} strokeWidth={3} />',
    ];

    for (const fragment of sharedAvatarFragments) {
      expect(identity).toContain(fragment);
      expect(businessSource).toContain(fragment);
    }
  });

  it('shares the identity block and metrics row with the business page', () => {
    const sharedIdentityFragments = [
      // Identity section shell and the avatar/metrics row it opens with.
      'border-b border-border bg-background px-4 pb-0 sm:px-6',
      'flex items-end gap-4 sm:gap-6',
      // Not 'pb-2 text-center sm:pb-6' as one fragment any more: BusinessPage's 4-column
      // grid (Posts/Companheiros/Serviços/Avaliações) needed gap-x-1/sm:gap-x-2 added to
      // stop long labels overlapping, which ProfilePage's 3-column grid never needed. The
      // padding/alignment classes below still genuinely match; only that one spacing
      // utility legitimately diverges now.
      'pb-2 text-center',
      'sm:pb-6',
      'px-1 py-2 transition-opacity hover:opacity-75',
      'block text-base font-bold text-foreground',
      // Not 'block text-[11px] ...' as one fragment: BusinessPage's labels also gained
      // 'truncate' as part of the same overlap fix above, which ProfilePage's 3-column
      // labels don't need. Test the part that is still identical.
      'text-[11px] text-muted-foreground sm:text-xs',
    ];

    for (const fragment of sharedIdentityFragments) {
      expect(identity).toContain(fragment);
      expect(businessSource).toContain(fragment);
    }
  });

  it('shares the page shell, cover, tab bar and sidebar with the business page', () => {
    const sharedShellFragments = [
      // Two-column shell.
      'max-w-5xl mx-auto px-1 sm:px-4 lg:px-8 pt-4',
      'grid grid-cols-1 lg:grid-cols-12 gap-6 pb-20',
      'lg:col-span-8 min-w-0',
      'hidden lg:col-span-4 lg:block lg:self-start lg:sticky lg:top-4 space-y-4',
      // Cover band: full-bleed on mobile (cancels the shell's own gutter/padding),
      // sized to match the group banner (ChatGroupPage), full border/radius from sm up.
      'relative -mx-1 -mt-4 h-32 border-b sm:mx-0 sm:mt-0 sm:rounded-sm sm:border md:h-48 overflow-hidden bg-surface-2 border-border',
      // Tab bar: full-width icon+label buttons with an inset underline.
      'relative flex min-w-[64px] flex-1 shrink-0 items-center justify-center gap-1.5 px-2 py-3 text-xs font-semibold transition-colors sm:gap-2',
      '<span className="absolute inset-x-0 bottom-0 h-0.5 bg-accent" />',
    ];

    for (const fragment of sharedShellFragments) {
      expect(profileSource).toContain(fragment);
      expect(businessSource).toContain(fragment);
    }
  });

  it('uses the translated cover CTA instead of hard-coding a slide count', () => {
    expect(profileSource).toContain("indicatorText={t('profileCoverClickCta') || 'CLICK!'}");
  });
});
