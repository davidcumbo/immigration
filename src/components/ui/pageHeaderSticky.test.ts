import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

/**
 * Every page header (except Feed) must match the profile toolbar: same sticky
 * top formula, and must not hide on scroll. Source-level lock for the owner
 * rule (2026-12-06).
 */
describe('page headers match profile level + sticky (except Feed)', () => {
  const surface = read('src/components/ui/surface.css');
  const profileCss = read('src/components/contactProfile.css');
  const navigation = read('src/components/Navigation.tsx');

  it('`.ui-bar` sticky top uses the same formula as `.contact-profile-toolbar`', () => {
    expect(profileCss).toContain('--contact-toolbar-top: max(0px, calc(env(safe-area-inset-top) - 10px));');
    expect(profileCss).toContain('.contact-profile-toolbar {\n  position: sticky;\n  top: var(--contact-toolbar-top);');
    expect(profileCss).toContain('  .contact-profile-page { --contact-toolbar-top: calc(2rem + env(safe-area-inset-top)); }');

    expect(surface).toContain('--ui-bar-sticky-top: max(0px, calc(env(safe-area-inset-top) - 10px));');
    expect(surface).toMatch(/\.ui-bar \{[^}]*position: sticky;[^}]*top: var\(--ui-bar-sticky-top\);/s);
    expect(surface).toContain('--ui-bar-sticky-top: calc(2rem + env(safe-area-inset-top));');
  });

  it('Navbar hide-on-scroll-down is Feed/Home only', () => {
    expect(navigation).toContain('isHome && !isNavVisible && "max-md:-translate-y-full"');
    // Must not hide the bar on every route (the old rule without `isHome`).
    expect(navigation).not.toMatch(/\n\s*!isNavVisible && "max-md:-translate-y-full"/);
  });

  it('every product page draws a stuck header (PageHeader / ui-bar / profile toolbar), except named surfaces', () => {
    // Surfaces that intentionally do not use the shared bar (immersive, auth, staff, wrappers).
    const exempt = new Set([
      'AdminPage.tsx', // staff dash-topbar (separate console surface)
      'AdsHandoffPage.tsx',
      'BusinessHandoffPage.tsx',
      'AuthPage.tsx',
      'ResetPassword.tsx',
      'MfaResetPage.tsx',
      'DeactivatedPage.tsx',
      'CompleteProfilePage.tsx', // Google post-login gate, no chrome bar
      'ShortsPage.tsx', // immersive player
      'CreatePostPage.tsx', // Notes-style /compose — own floating chrome, no site bar
      'MentoringCallPage.tsx', // call canvas
      'CommunityManagementPage.tsx', // CommunityManagementPanel → PageHeader
      'ProfilePage.tsx', // contact-profile-toolbar (the reference)
    ]);

    const pagesDir = join(root, 'src/pages');
    const files = readdirSync(pagesDir).filter((f) => f.endsWith('.tsx') && !f.includes('.test.'));
    const missing: string[] = [];
    for (const file of files) {
      if (exempt.has(file)) continue;
      const src = read(`src/pages/${file}`);
      const hasBar =
        src.includes('PageHeader') ||
        src.includes('ui-bar') ||
        src.includes('contact-profile-toolbar') ||
        src.includes('SitePageRoute'); // institutional wrappers → PageHeader
      if (!hasBar) missing.push(file);
    }
    expect(missing, `pages without a stuck header: ${missing.join(', ')}`).toEqual([]);
  });

  it('SitePageRoute, profile edit, case portal, and journey keep a stuck bar', () => {
    expect(read('src/pages/SitePageRoute.tsx')).toContain('PageHeader');
    expect(read('src/pages/ProfileEditPage.tsx')).toContain('className="ui-bar"');
    expect(read('src/components/ContactProfileHeader.tsx')).toContain('contact-profile-toolbar');
    expect(read('src/pages/PanfiloCasePortalPage.tsx')).toContain('PageHeader');
    expect(read('src/pages/MyJourneyPage.tsx')).toContain('overflow-x-clip');
    expect(read('src/pages/MyJourneyPage.tsx')).not.toMatch(/ui-page[^"]*overflow-hidden/);
    expect(read('src/pages/ProfessionalHub.tsx')).toMatch(/className="[^"]*overflow-x-clip/);
    expect(read('src/pages/ProfessionalHub.tsx')).not.toMatch(/className="[^"]*overflow-x-hidden/);
  });

  it('Feed has no site PageHeader; phone Home is immersive (stories + mode bar)', () => {
    const feed = read('src/components/Feed.tsx');
    const app = read('src/App.tsx');
    expect(feed).not.toContain('PageHeader');
    expect(feed).not.toContain('useHeaderScrollVisibility');
    expect(feed).toContain('HOME_FEED_LAYOUT.sheetTop');
    expect(app).toContain('isHomeRoute');
  });
});
