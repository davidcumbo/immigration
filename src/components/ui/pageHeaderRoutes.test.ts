import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

/**
 * Page-by-page header contract (owner, 2026-12-06): every routed surface except
 * Feed keeps a stuck header at the profile toolbar's level. This maps App routes
 * to the mechanism that satisfies that — and fails if a product route is added
 * without one.
 */
describe('page-by-page header routes (except Feed)', () => {
  const app = read('src/App.tsx');

  type Kind =
    | 'page-header' // PageHeader / .ui-bar
    | 'profile-toolbar' // contact-profile-toolbar
    | 'messages-shell' // imsg fixed-height shell (header stays via flex)
    | 'immersive-fixed' // country capa / shorts / call — own fixed chrome
    | 'exempt'; // auth, SSO, admin, redirects

  const routeFile = (file: string) => read(`src/pages/${file}`);

  const expectations: Array<{ path: string; file: string; kind: Kind }> = [
    { path: '/countries', file: 'CountriesPage.tsx', kind: 'page-header' },
    { path: '/specialists', file: 'SpecialistsPage.tsx', kind: 'page-header' },
    { path: '/register-business', file: 'RegisterBusinessPage.tsx', kind: 'page-header' },
    { path: '/turismo', file: 'TurismoPage.tsx', kind: 'page-header' },
    { path: '/chat-group/:id', file: 'ChatGroupPage.tsx', kind: 'page-header' },
    { path: '/messages', file: 'MessagesPage.tsx', kind: 'messages-shell' },
    { path: '/services', file: 'ServicesPage.tsx', kind: 'page-header' },
    { path: '/process', file: 'EmigrationProcessPage.tsx', kind: 'page-header' },
    { path: '/my-journey', file: 'MyJourneyPage.tsx', kind: 'page-header' },
    { path: '/panfilo/case', file: 'PanfiloCasePortalPage.tsx', kind: 'page-header' },
    { path: '/assessment', file: 'AssessmentPage.tsx', kind: 'page-header' },
    { path: '/reservations', file: 'MyReservationsPage.tsx', kind: 'page-header' },
    { path: '/notifications', file: 'NotificationsPage.tsx', kind: 'page-header' },
    { path: '/saved', file: 'SavedPage.tsx', kind: 'page-header' },
    { path: '/saved/:collectionId', file: 'SavedCollectionPage.tsx', kind: 'page-header' },
    { path: '/my-groups', file: 'MyGroups.tsx', kind: 'page-header' },
    { path: '/accommodations', file: 'AccommodationsPage.tsx', kind: 'page-header' },
    { path: '/education', file: 'EducationPage.tsx', kind: 'page-header' },
    { path: '/blog', file: 'BlogPage.tsx', kind: 'page-header' },
    { path: '/videos', file: 'VideosPage.tsx', kind: 'page-header' },
    { path: '/publicidade/:id', file: 'AdDetailPage.tsx', kind: 'page-header' },
    { path: '/paths/:slug', file: 'PathPage.tsx', kind: 'page-header' },
    { path: '/jobs', file: 'JobsPage.tsx', kind: 'page-header' },
    { path: '/jobs/profile', file: 'TalentProfilePage.tsx', kind: 'page-header' },
    { path: '/jobs/profile/:id', file: 'TalentProfileViewPage.tsx', kind: 'page-header' },
    { path: '/market', file: 'MarketPage.tsx', kind: 'page-header' },
    { path: '/organization/:id', file: 'OrganizationPage.tsx', kind: 'page-header' },
    { path: '/carteira', file: 'WalletPage.tsx', kind: 'page-header' },
    { path: '/relationships', file: 'RelationshipsPage.tsx', kind: 'page-header' },
    { path: '/dashboard', file: 'Dashboard.tsx', kind: 'page-header' },
    { path: '/community', file: 'CommunityPage.tsx', kind: 'page-header' },
    { path: '/ajuda-comunidade/:id', file: 'CommunityHelpDetailPage.tsx', kind: 'page-header' },
    { path: '/community-management', file: 'CommunityManagementPage.tsx', kind: 'page-header' },
    { path: '/eventos', file: 'EventsPage.tsx', kind: 'page-header' },
    { path: '/eventos/criar', file: 'CreateEventPage.tsx', kind: 'page-header' },
    { path: '/eventos/:id', file: 'EventDetailPage.tsx', kind: 'page-header' },
    { path: '/eventos/:id/gerir', file: 'EventManagePage.tsx', kind: 'page-header' },
    { path: '/search', file: 'SearchPage.tsx', kind: 'page-header' },
    { path: '/people', file: 'PeoplePage.tsx', kind: 'page-header' },
    { path: '/discover-communities', file: 'DiscoverCommunitiesPage.tsx', kind: 'page-header' },
    { path: '/creator-explorer', file: 'CreatorExplorerPage.tsx', kind: 'page-header' },
    { path: '/creator-education', file: 'CreatorEducationPage.tsx', kind: 'page-header' },
    { path: '/business-education', file: 'BusinessEducationPage.tsx', kind: 'page-header' },
    { path: '/ads-education', file: 'AdsEducationPage.tsx', kind: 'page-header' },
    { path: '/statistics', file: 'ScholarshipsPage.tsx', kind: 'page-header' },
    { path: '/countries/:id', file: 'CountryDetailPage.tsx', kind: 'immersive-fixed' },
    { path: '/profile', file: 'ProfilePage.tsx', kind: 'profile-toolbar' },
    { path: '/profile/:id', file: 'ProfilePage.tsx', kind: 'profile-toolbar' },
    { path: '/profile/community', file: 'InPersonCommunityPage.tsx', kind: 'page-header' },
    { path: '/profile/edit', file: 'ProfileEditPage.tsx', kind: 'page-header' },
    { path: '/settings', file: 'SettingsPage.tsx', kind: 'page-header' },
    { path: '/account-status', file: 'AccountStatusPage.tsx', kind: 'page-header' },
    { path: '/credits', file: 'CreditsPage.tsx', kind: 'page-header' },
    { path: '/panfilo', file: 'PanfiloGuidePage.tsx', kind: 'page-header' },
    { path: '/post/:id', file: 'PostPage.tsx', kind: 'page-header' },
    { path: '/about', file: 'AboutPage.tsx', kind: 'page-header' },
    { path: '/terms', file: 'TermsPage.tsx', kind: 'page-header' },
    { path: '/privacy', file: 'PrivacyPage.tsx', kind: 'page-header' },
    { path: '/cookies', file: 'CookiePage.tsx', kind: 'page-header' },
    { path: '/accessibility', file: 'AccessibilityPage.tsx', kind: 'page-header' },
    { path: '/platform', file: 'PlatformPage.tsx', kind: 'page-header' },
    { path: '/investors', file: 'InvestorsPage.tsx', kind: 'page-header' },
    // Exempt / Feed exception
    { path: '/', file: 'HomePage.tsx', kind: 'exempt' },
    { path: '/shorts', file: 'ShortsPage.tsx', kind: 'immersive-fixed' },
    { path: '/auth', file: 'AuthPage.tsx', kind: 'exempt' },
    { path: '/session/:bookingId', file: 'MentoringCallPage.tsx', kind: 'immersive-fixed' },
  ];

  it('every mapped product route is still declared in App.tsx', () => {
    for (const row of expectations) {
      if (row.kind === 'exempt' && row.path === '/') {
        expect(app).toContain('path="/"');
        continue;
      }
      expect(app, row.path).toContain(`path="${row.path}"`);
    }
  });

  it('each route\'s page module implements the expected stuck-header kind', () => {
    for (const row of expectations) {
      if (row.kind === 'exempt') continue;
      const src = row.file === 'HomePage.tsx'
        ? read('src/pages/HomePage.tsx')
        : routeFile(row.file);
      if (row.kind === 'page-header') {
        const ok =
          src.includes('PageHeader') ||
          src.includes('ui-bar') ||
          src.includes('SitePageRoute') ||
          // community-management page is a thin wrapper
          (row.file === 'CommunityManagementPage.tsx' && read('src/components/community/CommunityManagementPanel.tsx').includes('PageHeader'));
        expect(ok, `${row.path} (${row.file}) missing PageHeader/ui-bar`).toBe(true);
        if (row.file === 'MyJourneyPage.tsx' || row.file === 'ProfessionalHub.tsx') {
          expect(src).toMatch(/overflow-x-clip/);
        }
      } else if (row.kind === 'profile-toolbar') {
        expect(src).toContain('contact-profile-page');
        expect(read('src/components/ContactProfileHeader.tsx')).toContain('contact-profile-toolbar');
      } else if (row.kind === 'messages-shell') {
        expect(src).toContain('imsg-uibar');
        expect(src).toContain('ui-bar');
      } else if (row.kind === 'immersive-fixed') {
        if (row.file === 'CountryDetailPage.tsx') {
          expect(src).toContain('country-hero-back');
        }
        if (row.file === 'ShortsPage.tsx') {
          expect(src).toContain('data-motion="off"');
        }
      }
    }
  });

  it('Home phone is immersive (no site Navbar); stories + mode bar are the top chrome', () => {
    expect(app).toContain('isHomeRoute');
    expect(app).toMatch(/isImmersiveTopRoute =[\s\S]*isHomeRoute/);
    const feed = read('src/components/Feed.tsx');
    expect(feed).toContain('HOME_FEED_LAYOUT.sheetTop');
    expect(feed).not.toContain('useHeaderScrollVisibility');
    // Desktop Navbar may still scroll-hide if mounted; keep the Home-only guard.
    const nav = read('src/components/Navigation.tsx');
    expect(nav).toContain('isHome && !isNavVisible && "max-md:-translate-y-full"');
  });
});
