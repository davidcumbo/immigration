// Route path → translation key for page titles. Shared between the browser tab
// title (App.tsx's usePageTitle) and the mobile internal-page header (Navbar's
// "← Page Name" bar), so both stay in sync from one list instead of two.
//
// Checked longest-prefix-first so nested routes (e.g. "/specialists/:id") aren't
// shadowed by a shorter parent entry.
export const PAGE_TITLE_ROUTES: [string, string][] = [
  ['/auth', 'signInTitle'],
  ['/reset-password', 'resetPassword'],
  ['/my-journey', 'myJourney'],
  ['/relocation', 'relocTitle'],
  ['/assessment', 'assessTitle'],
  ['/videos', 'videos'],
  ['/pins', 'himmihPins'],
  ['/dashboard', 'dashboard'],
  ['/credits', 'aiCredits'],
  ['/specialist-settings', 'specialistSettings'],
  ['/settings', 'settings'],
  ['/messages', 'messages'],
  ['/notifications', 'notifications'],
  ['/saved', 'savedPageTitle'],
  ['/community-management', 'communityManagement'],
  ['/my-groups', 'myGroups'],
  ['/community', 'community'],
  ['/countries', 'destinations'],
  ['/specialists', 'specialists'],
  ['/register-business', 'registerBusinessTitle'],
  ['/turismo/jornada', 'interactiveJourney'],
  ['/turismo', 'turismo'],
  ['/chat-group', 'messages'],
  ['/process', 'process'],
  ['/services', 'services'],
  ['/reservations', 'myReservations'],
  ['/accommodations', 'accommodations'],
  ['/education', 'education'],
  ['/blog', 'blog'],
  ['/jobs', 'jobs'],
  ['/market', 'marketCentral'],
  ['/relationships', 'relationships'],
  ['/eventos', 'events'],
  ['/search', 'search'],
  ['/discover-communities', 'discoverCommunitiesTitle'],
  ['/statistics', 'scholarships'],
  ['/profile/community', 'inPersonCommunity'],
  ['/profile', 'profile'],
  ['/post', 'postAlt'],
  ['/session', 'mentoringSessionTitle'],
  ['/terms', 'termsOfServiceLink'],
  ['/privacy', 'privacyPolicyLink'],
  ['/cookies', 'cookieUseLink'],
  ['/about', 'aboutTitle'],
  ['/accessibility', 'accessibilityTitle'],
];

export function getPageTitleKey(pathname: string): string | undefined {
  const match = PAGE_TITLE_ROUTES
    .filter(([prefix]) => pathname.startsWith(prefix))
    .sort((a, b) => b[0].length - a[0].length)[0];

  return match?.[1];
}
