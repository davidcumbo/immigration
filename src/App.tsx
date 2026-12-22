import React, { useState, useEffect, lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Navbar, BottomNav, Sidebar } from './components/Navigation';
import { cn } from './lib/utils';
import { panfiloJourneyShowsStage, usePanfiloChatState } from './lib/activePanfiloChat';
import { PlatformMotionProvider, RouteTransition } from './components/ui/PlatformMotion';
// DeactivatedPage and CompleteProfilePage are rendered outside <Routes> (before the shared
// Suspense boundary further down), as early-exit branches in AppContent — so each gets its
// own small local <Suspense> at its render site instead. Neither is on the Home critical path
// (a deactivated account and an incomplete Google profile are both edge cases), so there is no
// reason for their code to ship in the entry bundle every visitor downloads.
const DeactivatedPage = lazy(() => import('./pages/DeactivatedPage').then(m => ({ default: m.DeactivatedPage })));
const CompleteProfilePage = lazy(() => import('./pages/CompleteProfilePage').then(m => ({ default: m.CompleteProfilePage })));
const MfaChallengeGate = lazy(() => import('./components/auth/MfaChallengeGate').then(m => ({ default: m.MfaChallengeGate })));

// What the early-exit branches above show while their chunk downloads — a neutral page, as none of
// them is a route RouteShell knows. The shared <Routes> boundary further down draws RouteShell.
const PAGE_FALLBACK = <StaticRouteShell />;

// Route pages are code-split (React.lazy) so the initial bundle stays small; each page
// downloads on first navigation. Rendered inside a <Suspense> boundary (see AppContent).
// Shorts/Specialists/Blog/Events reuse the importer functions from routePrefetch.ts — the
// same ones Navigation.tsx calls on hover/focus/idle — so there is exactly one import('./pages/X')
// call site per route (see that file for why).
import { importFeed, importMyJourneyPage, routeImporters } from './lib/routePrefetch';
import { importAdDetailPage } from './lib/ads/adDetailNav';
import { PublicLanding } from './components/PublicLanding';
// Feed used to be a static import — every visitor downloaded it as part of the
// entry chunk even on a route with nothing to do with Home (a shared blog
// link, a business page). It is Home's own content, not app-shell code, so
// it moved onto lazy() like every other route (Phase 8). Home navigation
// itself stays fast for a signed-in visitor via prefetchHomeOnIdle (see
// Navigation.tsx) warming this SAME importer in idle time.
// Signed-out `/` paints PublicLanding from the entry graph (marketing LCP) —
// it must NOT wait on the Feed chunk. Feed still returns PublicLanding too.
const Feed = lazy(importFeed);
const SpecialistsPage = lazy(routeImporters['/specialists']);
const RegisterBusinessPage = lazy(() => import('./pages/RegisterBusinessPage').then(m => ({ default: m.RegisterBusinessPage })));
const TurismoPage = lazy(() => import('./pages/TurismoPage').then(m => ({ default: m.TurismoPage })));
const CountriesPage = lazy(() => import('./pages/CountriesPage').then(m => ({ default: m.CountriesPage })));
const CountryDetailPage = lazy(() => import('./pages/CountryDetailPage').then(m => ({ default: m.CountryDetailPage })));
const PathPage = lazy(() => import('./pages/PathPage').then(m => ({ default: m.PathPage })));
const ScholarshipsPage = lazy(() => import('./pages/ScholarshipsPage').then(m => ({ default: m.ScholarshipsPage })));
const Dashboard = lazy(() => import('./pages/Dashboard').then(m => ({ default: m.Dashboard })));
// The admin dashboard and the employee panel are NOT routes of this app: they live only in the
// staff console (src/console, its own build and Worker, behind Cloudflare Access). This bundle
// carries no admin code and names no console address — the security gate checks both.
const CreditsPage = lazy(() => import('./pages/CreditsPage').then(m => ({ default: m.CreditsPage })));
const PanfiloGuidePage = lazy(() => import('./pages/PanfiloGuidePage').then(m => ({ default: m.PanfiloGuidePage })));
const DiscoverCommunitiesPage = lazy(() => import('./pages/DiscoverCommunitiesPage').then(m => ({ default: m.DiscoverCommunitiesPage })));
const PeoplePage = lazy(() => import('./pages/PeoplePage').then(m => ({ default: m.PeoplePage })));
const CreatorExplorerPage = lazy(() => import('./pages/CreatorExplorerPage').then(m => ({ default: m.CreatorExplorerPage })));
const CreatorEducationPage = lazy(() => import('./pages/CreatorEducationPage').then(m => ({ default: m.CreatorEducationPage })));
const BusinessEducationPage = lazy(() => import('./pages/BusinessEducationPage').then(m => ({ default: m.BusinessEducationPage })));
const AdsEducationPage = lazy(() => import('./pages/AdsEducationPage').then(m => ({ default: m.AdsEducationPage })));
const SearchPage = lazy(() => import('./pages/SearchPage').then(m => ({ default: m.SearchPage })));
const PostPage = lazy(() => import('./pages/PostPage').then(m => ({ default: m.PostPage })));
const ProfilePage = lazy(routeImporters['/profile']);
const InPersonCommunityPage = lazy(() => import('./pages/InPersonCommunityPage').then(m => ({ default: m.InPersonCommunityPage })));
const ProfileEditPage = lazy(() => import('./pages/ProfileEditPage').then(m => ({ default: m.ProfileEditPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then(m => ({ default: m.SettingsPage })));
const JobsPage = lazy(() => import('./pages/JobsPage').then(m => ({ default: m.JobsPage })));
const TalentProfilePage = lazy(() => import('./pages/TalentProfilePage').then(m => ({ default: m.TalentProfilePage })));
const TalentProfileViewPage = lazy(() => import('./pages/TalentProfileViewPage').then(m => ({ default: m.TalentProfileViewPage })));
const ServicesPage = lazy(() => import('./pages/ServicesPage').then(m => ({ default: m.ServicesPage })));
const CommunityPage = lazy(() => import('./pages/CommunityPage').then(m => ({ default: m.CommunityPage })));
const CommunityManagementPage = lazy(() => import('./pages/CommunityManagementPage').then(m => ({ default: m.CommunityManagementPage })));
const CreateEventPage = lazy(() => import('./pages/CreateEventPage').then(m => ({ default: m.CreateEventPage })));
const CreatePostPage = lazy(() => import('./pages/CreatePostPage').then(m => ({ default: m.CreatePostPage })));
const EventsPage = lazy(routeImporters['/eventos']);
const EventDetailPage = lazy(() => import('./pages/EventDetailPage').then(m => ({ default: m.EventDetailPage })));
const EventManagePage = lazy(() => import('./pages/EventManagePage').then(m => ({ default: m.EventManagePage })));
const CommunityHelpDetailPage = lazy(() => import('./pages/CommunityHelpDetailPage').then(m => ({ default: m.CommunityHelpDetailPage })));
const EmigrationProcessPage = lazy(() => import('./pages/EmigrationProcessPage').then(m => ({ default: m.EmigrationProcessPage })));
const MyJourneyPage = lazy(importMyJourneyPage);
const PanfiloCasePortalPage = lazy(() => import('./pages/PanfiloCasePortalPage').then(m => ({ default: m.PanfiloCasePortalPage })));
const AssessmentPage = lazy(() => import('./pages/AssessmentPage').then(m => ({ default: m.AssessmentPage })));
const ChatGroupPage = lazy(() => import('./pages/ChatGroupPage').then(m => ({ default: m.ChatGroupPage })));
const MessagesPage = lazy(() => import('./pages/MessagesPage').then(m => ({ default: m.MessagesPage })));
const AuthPage = lazy(() => import('./pages/AuthPage').then(m => ({ default: m.AuthPage })));
const ResetPassword = lazy(() => import('./pages/ResetPassword').then(m => ({ default: m.ResetPassword })));
// Recovery landing for the 2FA reset link emailed to the account address. Public on purpose
// (the mail is very often opened on a device where the person is not signed in); the token
// itself is the only credential and is validated server-side by redeem_mfa_reset().
const MfaResetPage = lazy(() => import('./pages/MfaResetPage').then(m => ({ default: m.MfaResetPage })));
const TermsPage = lazy(() => import('./pages/TermsPage').then(m => ({ default: m.TermsPage })));
const PrivacyPage = lazy(() => import('./pages/PrivacyPage').then(m => ({ default: m.PrivacyPage })));
const CookiePage = lazy(() => import('./pages/CookiePage').then(m => ({ default: m.CookiePage })));
const AboutPage = lazy(() => import('./pages/AboutPage').then(m => ({ default: m.AboutPage })));
const AccessibilityPage = lazy(() => import('./pages/AccessibilityPage').then(m => ({ default: m.AccessibilityPage })));
const PlatformPage = lazy(() => import('./pages/PlatformPage').then(m => ({ default: m.PlatformPage })));
const InvestorsPage = lazy(() => import('./pages/InvestorsPage').then(m => ({ default: m.InvestorsPage })));
const MyReservationsPage = lazy(() => import('./pages/MyReservationsPage').then(m => ({ default: m.MyReservationsPage })));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage').then(m => ({ default: m.NotificationsPage })));
const SavedPage = lazy(() => import('./pages/SavedPage').then(m => ({ default: m.SavedPage })));
const SavedCollectionPage = lazy(() => import('./pages/SavedCollectionPage').then(m => ({ default: m.SavedCollectionPage })));
const WelcomeStamp = lazy(() => import('./components/WelcomeStamp').then(m => ({ default: m.WelcomeStamp })));
const SaveToCollectionHost = lazy(() => import('./components/saved/SaveToCollectionHost').then(m => ({ default: m.SaveToCollectionHost })));
const AccommodationsPage = lazy(() => import('./pages/AccommodationsPage').then(m => ({ default: m.AccommodationsPage })));
const EducationPage = lazy(() => import('./pages/EducationPage').then(m => ({ default: m.EducationPage })));
const MyGroups = lazy(() => import('./pages/MyGroups'));
const BlogPage = lazy(routeImporters['/blog']);
const ShortsPage = lazy(routeImporters['/shorts']);
const VideosPage = lazy(() => import('./pages/VideosPage').then(m => ({ default: m.VideosPage })));
const AdDetailPage = lazy(importAdDetailPage);
const MarketPage = lazy(() => import('./pages/MarketPage').then(m => ({ default: m.MarketPage })));
const OrganizationPage = lazy(() => import('./pages/OrganizationPage').then(m => ({ default: m.OrganizationPage })));
const WalletPage = lazy(() => import('./pages/WalletPage').then(m => ({ default: m.WalletPage })));
// The video mentoring call. Lazy on its own: it is the one importer of the RealtimeKit SDK, which
// must stay out of every other visitor's download (vite.config.ts lists no manual chunk for it).
const MentoringCallPage = lazy(() => import('./pages/MentoringCallPage').then(m => ({ default: m.MentoringCallPage })));
// HIMMIH Ads sign-in handoff: the signed-in user confirms, then a one-time code (never the
// HIMMIH session) is sent to ads.immitrip.com. Renders its own signed-out state.
const AdsHandoffPage = lazy(() => import('./pages/AdsHandoffPage').then(m => ({ default: m.AdsHandoffPage })));
const BusinessHandoffPage = lazy(() => import('./pages/BusinessHandoffPage').then(m => ({ default: m.BusinessHandoffPage })));
const RelationshipsPage = lazy(() => import('./pages/RelationshipsPage').then(m => ({ default: m.RelationshipsPage })));
import { openNotificationChannel } from './lib/notificationBroadcast';
import { clearNotificationPreferencesCache, startBrowserNotificationAlerts } from './lib/browserNotificationAlerts';
import { supabase } from './lib/supabase';
import { SpecialistRedirect } from './components/SpecialistRedirect';
import { Skeleton, StaticRouteShell } from './components/ui/Skeleton';
import { RouteShell, hasStoredSession } from './components/ui/RouteShell';
import { Session } from '@supabase/supabase-js';
import { LanguageProvider, useLanguage } from './lib/LanguageContext';
import { ThemeProvider } from './lib/ThemeContext';
import { AuthProvider, useAuth } from './lib/AuthContext';
import { ActiveStoryAuthorsProvider } from './lib/ActiveStoryAuthorsContext';
import { SocialGuideGate } from './guide/social/SocialGuideGate';
import { BookingProvider, useBooking } from './lib/BookingContext';
import { ToastProvider } from './lib/ToastContext';
import { AppRouteTree } from './components/AppRouteTree';
import { ComplianceGate } from './components/ComplianceGate';
import { RouteErrorBoundary } from './components/RouteErrorBoundary';
import { AccountPreferencesSync } from './components/AccountPreferencesSync';
import { getPageTitleKey } from './lib/pageTitles';
import { slugForPath } from './content/legal/paths';
import { HOME_HEAD, applyHeadSeo } from './lib/pageHead';
import { releaseBootSplashHold, removeSeoStatic } from './lib/bootSplash';
import { communityGroupsTarget } from './lib/communityRoutes';

import logoImg from './assets/images/regenerated_image_1778660882384.png';
import { QueryProvider } from './components/QueryProvider';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PublishSlot } from './components/publish/PublishSlot';
import { StoryOpenHost } from './components/StoryOpenHost';
// Eager: a fast Acompanhar on a profile used to fire before a lazy chunk subscribed,
// and the carousel open was lost. Buffering still covers remounts.
import { SimilarAfterAccompanyHost } from './components/SimilarAfterAccompanyHost';
import { ActiveCallHost } from './components/mentoring/call/ActiveCallHost';
import { ActivePanfiloHost } from './components/panfilo/ActivePanfiloHost';
import { SessionCountdownHost } from './components/mentoring/session/SessionCountdownHost';
import { UpdateAvailableBanner } from './components/UpdateAvailableBanner';
import { InstallPromptProvider } from './lib/InstallPromptContext';
import { InstallPromptSheet } from './components/InstallPromptSheet';
import { DataSaverOffer } from './components/DataSaverOffer';
import { AppSoundAlerts } from './components/AppSoundAlerts';
import { PermissionAskDialog } from './components/PermissionAskDialog';
import { CookieConsentHost } from './analytics/CookieConsentHost';
import { TransferSelfieHost } from './components/TransferSelfieHost';
import { NATIVE_BUILD } from './lib/platform';
import { NativeShell } from './components/native/NativeShell';
import { RoutePerformanceProbe } from './lib/performance/RoutePerformanceProbe';
import { DesktopMessagesDock } from './components/DesktopMessagesDock';
import { isFirstSignIn } from './lib/welcomeStamp';

const BookingModal = lazy(() => import('./components/BookingModal').then(m => ({ default: m.BookingModal })));

function BookingModalSlot() {
  const { isOpen } = useBooking();
  if (!isOpen) return null;

  return (
    <Suspense fallback={null}>
      <BookingModal />
    </Suspense>
  );
}

/**
 * The old addresses of a loose list of groups. Groups are always shown inside their community
 * (the owner, 2026-10-09), so these open the communities — or, with ?id=, that very group.
 */
function CommunityGroupsRedirect() {
  const { search } = useLocation();
  return <Navigate to={communityGroupsTarget(search)} replace />;
}

/**
 * After sign-in, return to the place that sent the member to /auth (and keep any
 * nested navigation state — e.g. Destinos "Criar uma nova viagem" → Panfilo start).
 * A bare /auth visit with a session still lands on Home.
 */
function AuthSignedInRedirect() {
  const location = useLocation();
  const from = (location.state as { from?: { pathname?: string; search?: string; hash?: string; state?: unknown } } | null)?.from;
  if (from?.pathname && from.pathname !== '/auth') {
    return (
      <Navigate
        to={{ pathname: from.pathname, search: from.search ?? '', hash: from.hash ?? '' }}
        state={from.state}
        replace
      />
    );
  }
  return <Navigate to="/" replace />;
}

function PublicProfileRedirect() {
  const { publicId } = useParams();
  const navigate = useNavigate();

  useEffect(() => {
    const fetchId = async () => {
      if (!publicId) return;

      // 1. A specialist's public id opens the owner's profile — the one profile a person has.
      const { data: businessData } = await supabase
        .from('business_profiles')
        .select('owner_id')
        .eq('public_id', publicId)
        .maybeSingle();

      if (businessData?.owner_id) {
        navigate(`/profile/${businessData.owner_id}`, { replace: true });
        return;
      }

      // 2. Try User Profiles (if format is EDX-USR-XXXXXX)
      if (publicId.startsWith('EDX-USR-')) {
        const prefix = publicId.replace('EDX-USR-', '').toLowerCase();
        // Since we only have the first 6 chars of UUID, we find profiles starting with it
        // This might not be 100% unique but it's the current implementation logic
        const { data: userData } = await supabase
          .from('profiles')
          .select('id')
          .ilike('id', `${prefix}%`)
          .maybeSingle();

        if (userData) {
          navigate(`/profile/${userData.id}`, { replace: true });
          return;
        }
      }

      // Fallback
      navigate('/', { replace: true });
    };
    fetchId();
  }, [publicId, navigate]);

  return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <Skeleton className="w-10 h-10 rounded-full" />
    </div>
  );
}

/** Home: join screen for signed-out visitors (no Feed chunk); Feed when signed in. */
function HomePage() {
  const { session } = useAuth();
  if (!session) return <PublicLanding />;
  return <Feed />;
}

// Route path → translation key for the SEO <meta name="description">. Only the
// public, indexable pages worth a distinct snippet get an entry — everything else
// keeps the site-wide description already in index.html (DEFAULT_META_DESCRIPTION
// below: src/lib/pageHead.ts HOME_HEAD, which a test keeps equal to index.html, since
// it's static markup Google reads before any JS runs). The institutional pages
// (/about, /terms, /privacy, /cookies, /accessibility) are not listed: they carry
// their whole head, description included, from src/content/legal (see usePageTitle).
const PAGE_META_DESCRIPTIONS: [string, string][] = [
  ['/specialists', 'metaDescSpecialists'],
  ['/services', 'metaDescServices'],
  ['/accommodations', 'metaDescAccommodations'],
  ['/jobs', 'metaDescJobs'],
  ['/education', 'metaDescEducation'],
  ['/blog', 'metaDescBlog'],
  ['/countries', 'metaDescCountries'],
  ['/process', 'metaDescProcess'],
  ['/market', 'metaDescMarket'],
  ['/turismo', 'metaDescTurismo'],
];

const DEFAULT_META_DESCRIPTION = HOME_HEAD.description;

// Keeps the browser tab title (and, for the pages that matter for search, the meta
// description) in sync with the current route — was hard-coded to "Immigration"
// everywhere before. Falls back to the bare brand name / site-wide description on
// "/" and on routes with no dedicated entry (e.g. the demo page).
function usePageTitle() {
  const location = useLocation();
  const { t, language } = useLanguage();

  useEffect(() => {
    // An article's page, and a country's, own their head (BlogPage and CountryDetailPage apply it).
    if (
      location.pathname.startsWith('/blog/')
      || location.pathname.startsWith('/countries/')
      || location.pathname === '/creator-education'
      || location.pathname === '/business-education'
      || location.pathname === '/ads-education'
    ) return undefined;

    const titleKey = getPageTitleKey(location.pathname);

    document.title = titleKey ? `${t(titleKey)} · HIMMIH` : 'HIMMIH';

    const descMatch = PAGE_META_DESCRIPTIONS
      .filter(([prefix]) => location.pathname.startsWith(prefix))
      .sort((a, b) => b[0].length - a[0].length)[0];

    document.querySelector('meta[name="description"]')
      ?.setAttribute('content', descMatch ? t(descMatch[1]) : DEFAULT_META_DESCRIPTION);

    // The institutional pages take over the whole head — title, description, canonical, share card
    // and structured data — in the member's language; any other route puts the home head back.
    // Without this every route kept the home page's canonical, i.e. "/about is a copy of /".
    const pathname = location.pathname;
    if (!slugForPath(pathname)) {
      applyHeadSeo(null);
      // Opened as a static page and then moved elsewhere: its article has nothing left to cover.
      removeSeoStatic();
      return undefined;
    }
    // The head is built from the pages' text, which is not part of the app shell: it loads here, on
    // these five routes only, next to the route's own chunk.
    let current = true;
    import('./lib/pageSeo')
      .then(({ headSeoForPath }) => { if (current) applyHeadSeo(headSeoForPath(pathname, language)); })
      .catch(() => { /* the head stays as it was; the page itself still draws (vite:preloadError reloads on a stale chunk) */ });
    return () => { current = false; };
  }, [location.pathname, t, language]);
}

/**
 * `chrome={false}` draws the same frame without the navigation bars: what App shows while the
 * session is checked, so the route's shell sits exactly where the page will, and the bars (which
 * need the session to know what to show) join it rather than move it.
 */
function Layout({ children, chrome = true }: { children: React.ReactNode; chrome?: boolean }) {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const location = useLocation();
  const { session } = useAuth();
  // Signed out, `/` is the full-screen "Join HIMMIH" landing (PublicLanding.tsx, the join
  // screen): like the auth screens it has no navigation bars around it.
  const isAuthPage = ['/auth', '/reset-password'].includes(location.pathname) ||
    (location.pathname === '/' && !session);
  // Home: no mobile site header — stories + Feed mode bar are the top chrome
  // (owner: remove the cabeçalho; Create/search/messages live in the mode bar).
  // Desktop still keeps the slim logo Navbar (immersive top hides it only on a phone).
  // A video session is a full-screen call: no bar, no rail, no dock — the same bare frame as
  // Shorts' canvas, and like the auth screens nothing floats over it either.
  const isCallRoute = /^\/session\/[^/]+$/.test(location.pathname);
  // Notes-style publication editor — own full-page chrome, no platform bars (owner, 2026-12-09).
  const isComposeRoute = location.pathname === '/compose';
  const isBareRoute = isCallRoute || isComposeRoute;
  const hideNavbar = isAuthPage || isBareRoute;
  const isHomeRoute = location.pathname === '/' && Boolean(session);

  const searchParams = new URLSearchParams(location.search);
  // Conversation chat open: DM thread, or a group/event topic room. The collapsed
  // footer FAB stays off those screens only (owner, 2026-12-06); inbox / group mast /
  // every other page keeps it.
  const isConversationChat =
    (location.pathname === '/messages' && searchParams.has('id')) ||
    (location.pathname.startsWith('/chat-group') && searchParams.has('topic'));
  // Navbar still hides for the whole chat-group surface on a phone (its own cover bar).
  const isChatOpenOnMobile =
    (location.pathname === '/messages' && searchParams.has('id')) ||
    location.pathname.startsWith('/chat-group');
  // Full-screen Panfilo on /my-journey draws its own header — never stack the site Navbar
  // (Travel Dashboard + Create Post) on top of PanfiloChatHeader.
  const panfiloChatState = usePanfiloChatState();
  const isJourneyPanfiloStage = panfiloJourneyShowsStage(location.pathname, panfiloChatState);
  const isMessagesRoute = location.pathname === '/messages';
  // Shorts renders its own edge-to-edge `100dvh` video canvas and draws it BEHIND
  // the still-visible, floating (fixed-position) Navbar/BottomNav rather than boxed
  // between them — see ShortsPage.tsx's header comment. That only works if `main`
  // stops reserving top/bottom padding for those bars on this route specifically;
  // Navbar/BottomNav still render (their own z-50 keeps them on top), so navigation
  // stays available exactly as before, just floating over the video instead of
  // beside a shrunk box.
  const isShortsRoute = location.pathname.startsWith('/shorts');
  // Pages that draw their own header bar. On mobile the Navbar's back+title strip
  // would sit right on top of it, so it is hidden there and these pages carry the
  // only header — /profile/edit is the reference for how that reads.
  const isProfileSurfaceRoute =
    location.pathname === '/profile' ||
    /^\/profile\/[^/]+$/.test(location.pathname) ||
    /^\/specialists\/[^/]+$/.test(location.pathname);
  const isContactProfileRoute = isProfileSurfaceRoute || location.pathname === '/settings';
  // Destinos country page: capa goes to the top of the screen (mockup) — no mobile navbar strip above it.
  const isCountryDetailRoute = /^\/countries\/[^/]+$/i.test(location.pathname);
  const isImmersiveTopRoute = isContactProfileRoute || isCountryDetailRoute || isHomeRoute;
  // Sticky banners park under `.site-navbar` when it is on screen; immersive phone
  // (navbar `hidden md:block`) only clears the status bar until the desktop bar appears.
  const bannersUnderNavbar = chrome && !hideNavbar && !isChatOpenOnMobile && !isJourneyPanfiloStage && !isImmersiveTopRoute;

  return (
    <div className={cn(
      'min-h-screen relative overflow-x-clip',
      // Compose / Shorts / open conversation chat paint their own full-bleed canvas
      // (fixed inset + topic/imsg colour). Keep the shell transparent so pink-mode
      // `bg-background` (#FDE7F0) cannot show as a pale strip under the home indicator.
      (isBareRoute || isShortsRoute || isConversationChat || isJourneyPanfiloStage) ? 'bg-transparent' : 'bg-background',
    )}>
      <div className="relative z-10 flex flex-col min-h-screen">
        {chrome && !hideNavbar && (
          <div className={cn((isChatOpenOnMobile || isJourneyPanfiloStage || isImmersiveTopRoute) ? "hidden md:block" : "block")}>
            <Navbar onMenuClick={() => setIsSidebarOpen(!isSidebarOpen)} />
          </div>
        )}
        {chrome && !isAuthPage && !isBareRoute && <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />}
        <main className={cn(
          // Every route adopts the surface language here rather than page by page, so
          // none is left behind — /profile/edit is the screen it describes. Two draw
          // their own canvas instead: the Shorts player, and the profile pages
          // (contactProfile.css). Settings is in `isContactProfileRoute` only to hide
          // the mobile navbar, and brings the language itself via `<UiPage>`.
          !isShortsRoute && !isProfileSurfaceRoute && !isBareRoute && "ui-page",
          // Clears the fixed Sidebar: its own left offset plus its width, so the
          // content starts flush against the rail instead of under it.
          (!isAuthPage && !isBareRoute) && "md:pl-[296px] lg:pl-[392px]",
          // Matches collapsed BottomNav FAB (1.25rem + 44px circle + gap); grows with safe-area.
          // Conversation chats leave the FAB off. Shorts is a fixed full-bleed canvas —
          // main must not reserve FAB padding or Layout paper peeks as a bottom bar.
          !isConversationChat && !isJourneyPanfiloStage && !isAuthPage && !isBareRoute && !isShortsRoute && "pb-[calc(1.25rem+44px+0.5rem+env(safe-area-inset-bottom))] md:pb-0",
          "flex-grow relative",
          // Not on Shorts: it is a fixed full-screen canvas, and easing its padding away
          // (the Navbar's 2rem, on the way in from another page) slid every control 32px
          // under the finger for 0.3s — measured on the back button, the tabs and the rail.
          !isShortsRoute && !isComposeRoute && "transition-all duration-300",
          // Matches Navbar's own fixed height (h-[2rem+inset]) — same reasoning.
          !isChatOpenOnMobile && !isJourneyPanfiloStage && !hideNavbar && !isShortsRoute && !isImmersiveTopRoute && "pt-[calc(2rem+env(safe-area-inset-top))]",
          isImmersiveTopRoute && !hideNavbar && !isShortsRoute && "pt-0 md:pt-[calc(2rem+env(safe-area-inset-top))]",
          (isChatOpenOnMobile || isJourneyPanfiloStage || hideNavbar || isShortsRoute || isComposeRoute) && "pt-0"
        )}>
          {/* Connectivity + deploy banners — in-flow under the site navbar (not fixed under the status bar). */}
          {chrome && !isAuthPage && !isBareRoute && (
            <>
              <OfflineIndicator underNavbar={bannersUnderNavbar} />
              <UpdateAvailableBanner underNavbar={bannersUnderNavbar} />
            </>
          )}
          {/* On a computer every page beside the menu sits in the Painel de Viagem's column (`.platform-column`,
              index.css); the Shorts player, Messages and a call keep the whole screen (the owner, 2026-10-31). */}
          <div className={cn("max-w-screen-2xl mx-auto w-full", !isAuthPage && !isBareRoute && !isShortsRoute && !isMessagesRoute && !isComposeRoute && "platform-column")}>
            <RouteTransition transitionKey={location.pathname} className={cn(!location.pathname.startsWith('/profile') && !isCountryDetailRoute && !isBareRoute && !isComposeRoute && "platform-mobile-card-gutter")}>
              {children}
            </RouteTransition>
          </div>
        </main>
        {chrome && !isAuthPage && !isBareRoute && (
          <div className={cn((isConversationChat || isJourneyPanfiloStage) ? 'hidden' : 'block')}>
            <BottomNav onMenuClick={() => setIsSidebarOpen(!isSidebarOpen)} />
          </div>
        )}
        {chrome && !isAuthPage && !isBareRoute && <DesktopMessagesDock />}
      </div>
    </div>
  );
}

function AppContent() {
  const { session, profile, sessionLoading, refreshProfile } = useAuth();
  const { t } = useLanguage();
  const location = useLocation();
  usePageTitle();

  // Non-home cold starts never mount Feed — release the splash hold so deep links work.
  useEffect(() => {
    if (location.pathname !== '/') releaseBootSplashHold();
  }, [location.pathname]);

  // Second-factor gate: a session is AAL1 right after sign-in even when the user has a verified
  // TOTP factor, so we must challenge them up to AAL2 before letting them into the app. The check
  // runs in the background (never blocking a normal, non-MFA user's load) and only flips
  // `mfaRequired` true once Supabase confirms this session can, and has not yet, reached aal2.
  // Fail-open on any error so a transient failure can never lock anyone out.
  const [mfaRequired, setMfaRequired] = useState(false);
  // One private topic for this account's new notifications, for as long as the
  // session is open. Payload: id + display fields for browser OS alerts; the
  // list still re-reads the table. Push prefs gate the browser popup.
  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) {
      clearNotificationPreferencesCache();
      return;
    }
    let cancelled = false;
    let channel: Awaited<ReturnType<typeof openNotificationChannel>> | null = null;
    const stopBrowserAlerts = startBrowserNotificationAlerts();
    void openNotificationChannel(userId).then((opened) => {
      if (cancelled) {
        void supabase.removeChannel(opened);
        return;
      }
      channel = opened;
    });
    return () => {
      cancelled = true;
      stopBrowserAlerts();
      clearNotificationPreferencesCache();
      if (channel) void supabase.removeChannel(channel);
    };
  }, [session?.user?.id]);
  useEffect(() => {
    if (!session) { setMfaRequired(false); return; }
    let cancelled = false;
    supabase.auth.mfa.getAuthenticatorAssuranceLevel()
      .then(({ data, error }) => {
        if (cancelled || error || !data) return;
        setMfaRequired(data.currentLevel === 'aal1' && data.nextLevel === 'aal2');
      })
      .catch(() => { /* fail open — never block on a check failure */ });
    return () => { cancelled = true; };
  }, [session]);

  // Gate on `sessionLoading`, not `loading`: every route below decides whether to render off
  // `session` alone (see isPublicRoute and the per-route `session ? X : <Navigate>` checks),
  // and `sessionLoading` clears as soon as that's known — normally a synchronous localStorage
  // read. `loading` additionally waits on the profile + worker network round trips, which only
  // the deactivation/incomplete-profile checks below need — handled at those call sites, so a
  // page like Home is not held behind auth data it never asked for.
  // The route's own shell inside the bare Layout, as the routes' Suspense draws it next — not a
  // generic dashboard, whose six sidebar rows and two side cards stacked up on a phone as shapes
  // the page never has. Whether a session exists is read from storage: the client has not said yet.
  if (sessionLoading) {
    return (
      <Layout chrome={false}>
        <RouteShell signedIn={hasStoredSession()} />
      </Layout>
    );
  }

  // Routes a logged-out visitor may browse. Everything here is content the
  // database already serves to the `anon` role — public content pages plus the
  // legal/marketing pages. Anything personal or transactional (profile,
  // messages, notifications, journey, bookings, admin) is absent on
  // purpose and still bounces to /auth below.
  //
  // NARROWED 2026-08-27: this used to also cover the *list/search* surfaces of the whole
  // platform (the /specialists directory, /jobs board, /accommodations listings, /market,
  // /turismo, /community, /statistics, /shorts, /countries, /education, /services,
  // /register-business, and generic /post/:id feed posts). Reduced by design to a small,
  // deliberate SEO/legal/acquisition surface — the main social product requires a session.
  // Every route kept here is one of two things: content the objective explicitly names as
  // public, or a screen that must work before a session exists (auth, password reset).
  //
  // Keep this list in sync with what each route actually queries: a route only belongs here
  // if it is wired to the public Worker/RPC surface (see worker/cache/publicSurface.ts) or is
  // fully static. A route added here without that wiring renders empty for a logged-out
  // visitor rather than actually working — which is exactly the bug this narrowing fixes for
  // the five kept below (they now call /api/public/* instead of querying Supabase directly).
  //
  // "/" is the main Feed component, but Feed itself renders a static landing view (no queries
  // fired) when there is no session — see src/components/Feed.tsx — so this entry does not
  // reopen the feed itself to anonymous reads.
  //
  // Blog is a special case: the list at bare `/blog` is NOT public, only an individual article
  // reached via `/blog?slug=...` is (see BlogPage.tsx). Path-only matching can't see the query
  // string, so it gets its own check below rather than a plain `.includes()`/prefix entry.
  const isBlogArticleDeepLink = location.pathname === '/blog' && location.search.includes('slug=');

  // The profile prefix is here because a specialist's profile IS their public page now (one
  // person, one profile — the owner, 2026-10-22), reached through /api/public/specialist like
  // their page was, and the old /specialists/<id> address only redirects to it. It is safe: the
  // bare profile route, the editor and the community page under the same prefix each carry
  // their own `session ? … : <Navigate to="/auth">` in the route tree below, so the only route
  // this opens is /profile/:id — and ProfilePage decides it, sending a visitor with no session
  // to the Join screen for any profile that is not a listed specialist's.
  //
  // A country's own page, /countries/<code>, is public so the 244 of them can be indexed (the owner,
  // 2026-10-30: "indexe todos países"): it is FULLY STATIC (the ISO list, the facts and the guides ship
  // with the app) — the one part that queries the database, the Comunidade tab, is not drawn without a
  // session (CountryDetailPage). The bare list, `/countries`, stays behind the login.
  const isPublicRoute =
    ['/auth', '/reset-password', '/mfa-reset', '/terms', '/privacy', '/cookies', '/about', '/platform', '/investors', '/accessibility', '/creator-education', '/business-education', '/ads-education', '/']
      .includes(location.pathname) ||
    ['/specialists/', '/profile/', '/jobs/', '/accommodations/', '/eventos/', '/blog/', '/countries/']
      .some((prefix) => location.pathname.startsWith(prefix)) ||
    isBlogArticleDeepLink;

  if (!session && !isPublicRoute) {
    return <Navigate to="/auth" replace state={{ from: location }} />;
  }

  if (session && profile?.is_active === false) {
    return (
      <Suspense fallback={PAGE_FALLBACK}>
        <DeactivatedPage profile={profile} onActivateRequest={() => refreshProfile()} />
      </Suspense>
    );
  }

  // Google sign-in never collects continent/country (the email/password signup
  // form does, via signUp options.data — see AuthPage.tsx), so handle_new_user()
  // leaves them null for a Google account. Scoped to provider === 'google' only:
  // pre-existing email accounts with the same gap (legacy data, unrelated to this
  // feature) must not suddenly get locked out of the app they already use.
  if (
    session &&
    profile &&
    session.user.app_metadata?.provider === 'google' &&
    (!profile.continent || !profile.country)
  ) {
    return (
      <Suspense fallback={PAGE_FALLBACK}>
        <CompleteProfilePage userId={session.user.id} onComplete={() => refreshProfile()} />
      </Suspense>
    );
  }

  // A user who enabled 2FA must clear the TOTP challenge (AAL1 -> AAL2) before reaching the app.
  // '/mfa-reset' is deliberately exempt: someone stuck behind this gate must still be able to
  // open their own recovery link in the same browser, or the recovery flow would be unreachable.
  if (session && mfaRequired && location.pathname !== '/mfa-reset') {
    return (
      <Suspense fallback={PAGE_FALLBACK}>
        <MfaChallengeGate onVerified={() => setMfaRequired(false)} />
      </Suspense>
    );
  }

  return (
    <ToastProvider>
        <BookingProvider>
          <Layout>
            <RouteErrorBoundary>
            <Suspense fallback={<RouteShell signedIn={!!session} />}>
            <AppRouteTree>
              <Route path="/" element={<HomePage />} />
              <Route path="/post/:id" element={<PostPage />} />
              {/* Signed in already: Home. Staff no longer land anywhere else — the admin and
                  employee panels are not part of this app (see the note on the lazy imports). */}
              <Route path="/auth" element={session ? <AuthSignedInRedirect /> : <AuthPage />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              <Route path="/mfa-reset" element={<MfaResetPage />} />
              <Route path="/community-groups" element={<CommunityGroupsRedirect />} />
              <Route path="/groups" element={<CommunityGroupsRedirect />} />
              <Route path="/countries" element={<CountriesPage />} />
              <Route path="/specialists" element={<SpecialistsPage />} />
              <Route path="/register-business" element={<RegisterBusinessPage />} />
              <Route path="/turismo" element={<TurismoPage />} />
              <Route path="/chat-group/:id" element={session ? <ChatGroupPage /> : <Navigate to="/auth" replace />} />
              <Route path="/messages" element={session ? <MessagesPage /> : <Navigate to="/auth" replace />} />
              <Route path="/specialists/:id" element={<SpecialistRedirect />} />
              <Route path="/services" element={<ServicesPage />} />
              <Route path="/process" element={<EmigrationProcessPage />} />
              <Route path="/my-journey" element={session ? <MyJourneyPage /> : <Navigate to="/auth" replace />} />
              <Route path="/panfilo/case" element={session ? <PanfiloCasePortalPage /> : <Navigate to="/auth" replace />} />
              <Route path="/relocation" element={session ? <Navigate to="/my-journey?tab=relocation" replace /> : <Navigate to="/auth" replace />} />
              <Route path="/assessment" element={session ? <AssessmentPage /> : <Navigate to="/auth" replace />} />
              <Route path="/reservations" element={session ? <MyReservationsPage /> : <Navigate to="/auth" replace />} />
              <Route path="/notifications" element={session ? <NotificationsPage /> : <Navigate to="/auth" replace />} />
              <Route path="/saved" element={session ? <SavedPage /> : <Navigate to="/auth" replace />} />
              <Route path="/saved/all" element={session ? <SavedCollectionPage /> : <Navigate to="/auth" replace />} />
              <Route path="/saved/:collectionId" element={session ? <SavedCollectionPage /> : <Navigate to="/auth" replace />} />
              <Route path="/my-groups" element={session ? <MyGroups /> : <Navigate to="/auth" replace />} />
              <Route path="/accommodations" element={<AccommodationsPage />} />
              <Route path="/accommodations/:id" element={<AccommodationsPage />} />
              <Route path="/education" element={<EducationPage />} />
              <Route path="/blog" element={<BlogPage />} />
              <Route path="/blog/:slug" element={<BlogPage />} />
              {/* Shorts are browsable logged-out, like the other content pages. Publishing
                  is gated server-side by business-page ownership, not by this route. */}
              <Route path="/shorts" element={<ShortsPage />} />
              <Route path="/shorts/:id" element={<ShortsPage />} />
              <Route path="/videos" element={<VideosPage />} />
              {/* The detail page a sponsored card over a Short opens. Not on the public
                  allowlist: ad copy is inventory sold to reach members, not an SEO surface. */}
              <Route path="/publicidade/:id" element={<AdDetailPage />} />
              {/* Paths — the intent layer over video discovery. Authenticated only:
                  an inferred Path is personal, and this platform has no guest-persistence
                  mechanism to attach one to safely, so it is deliberately absent for
                  logged-out visitors rather than approximated. */}
              <Route path="/paths/:slug" element={<PathPage />} />
              <Route path="/jobs" element={<JobsPage />} />
              <Route path="/jobs/:id" element={<JobsPage />} />
              {/* The member's Professional Profile (HIMMIH Talent), and one a member made public —
                  signed-in members only, never anonymous. */}
              <Route path="/jobs/profile" element={session ? <TalentProfilePage /> : <Navigate to="/auth" replace />} />
              <Route path="/jobs/profile/:id" element={session ? <TalentProfileViewPage /> : <Navigate to="/auth" replace />} />
              <Route path="/market" element={<MarketPage />} />
              <Route path="/market/category" element={<Navigate to="/market" replace />} />
              <Route path="/market/category/:categoryId" element={<MarketPage />} />
              <Route path="/market/:id" element={<MarketPage />} />
              {/* An organization's own page: its products, its jobs, what it is (signed-in members). */}
              <Route path="/organization/:id" element={<OrganizationPage />} />
              {/* A balance is never public: no session, no wallet. */}
              <Route path="/carteira" element={session ? <WalletPage /> : <Navigate to="/auth" replace />} />
              {/* The video session of an approved booking. The Worker and the database decide who
                  may join on every request; the session check here is only the usual front door. */}
              <Route path="/session/:bookingId" element={session ? <MentoringCallPage /> : <Navigate to="/auth" replace />} />
              <Route path="/relationships" element={<RelationshipsPage />} />
              
              {/* Protected Routes */}
              <Route path="/dashboard" element={session ? <Dashboard /> : <Navigate to="/auth" replace />} />
              <Route path="/community" element={<CommunityPage />} />
              <Route path="/ajuda-comunidade/:id" element={session ? <CommunityHelpDetailPage /> : <Navigate to="/auth" replace />} />
              <Route path="/community-management" element={session ? <CommunityManagementPage /> : <Navigate to="/auth" replace />} />
              {/* Any signed-in member may create an event; CreateEventPage hides
                  monetization unless they are admin/leader/coordinator. */}
              <Route path="/compose" element={session ? <CreatePostPage /> : <Navigate to="/auth" replace />} />
              <Route path="/eventos/criar" element={session ? <CreateEventPage /> : <Navigate to="/auth" replace />} />
              <Route path="/eventos" element={<EventsPage />} />
              <Route path="/eventos/:id/gerir" element={session ? <EventManagePage /> : <Navigate to="/auth" replace />} />
              <Route path="/eventos/:id" element={<EventDetailPage />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/people" element={session ? <PeoplePage /> : <Navigate to="/auth" replace />} />
              <Route path="/discover-communities" element={session ? <DiscoverCommunitiesPage /> : <Navigate to="/auth" replace />} />
              <Route path="/creator-explorer" element={session ? <CreatorExplorerPage /> : <Navigate to="/auth" replace />} />
              <Route path="/creator-education" element={<CreatorEducationPage />} />
              <Route path="/business-education" element={<BusinessEducationPage />} />
              <Route path="/ads-education" element={<AdsEducationPage />} />
              <Route path="/statistics" element={<ScholarshipsPage />} />
              <Route path="/statistics/:id" element={<ScholarshipsPage />} />
              <Route path="/countries/:id" element={<CountryDetailPage />} />
              <Route path="/profile" element={session ? <ProfilePage /> : <Navigate to="/auth" replace />} />
              <Route path="/profile/community" element={session ? <InPersonCommunityPage /> : <Navigate to="/auth" replace />} />
              <Route path="/profile/edit" element={session ? <ProfileEditPage /> : <Navigate to="/auth" replace />} />
              <Route path="/profile/:id" element={<ProfilePage />} />
              <Route path="/settings" element={session ? <SettingsPage /> : <Navigate to="/auth" replace />} />
              <Route path="/profile-redirect/:publicId" element={<PublicProfileRedirect />} />
              <Route path="/credits" element={session ? <CreditsPage /> : <Navigate to="/auth" replace />} />
              <Route path="/panfilo" element={<PanfiloGuidePage />} />
              <Route path="/ads-sso" element={<AdsHandoffPage />} />
              <Route path="/business-sso" element={<BusinessHandoffPage />} />
              <Route path="/terms" element={<TermsPage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="/cookies" element={<CookiePage />} />
              <Route path="/about" element={<AboutPage />} />
              <Route path="/accessibility" element={<AccessibilityPage />} />
              <Route path="/platform" element={<PlatformPage />} />
              <Route path="/investors" element={<InvestorsPage />} />
              
              <Route path="*" element={<Navigate to="/" replace />} />
            </AppRouteTree>
            </Suspense>
            </RouteErrorBoundary>
          </Layout>
        <BookingModalSlot />
        {/* A new member's welcome: the APPROVED! stamp once, on the account's first sign-in —
            email or Google — after any gate above (lib/welcomeStamp.ts). */}
        {session?.user && isFirstSignIn(session.user, Date.now()) && <Suspense fallback={null}><WelcomeStamp userId={session.user.id} /></Suspense>}
        {/* The first-visit guide: a bubble on the first visit to each page, after the stamp (src/guide/;
            docs/guia-primeira-vez.md). Downloads nothing for a member who has finished it. */}
        {session?.user && <SocialGuideGate userId={session.user.id} />}
        {/* "Guardado · Guardar na coleção" after any save, and the sheet it opens. */}
        {session && <Suspense fallback={null}><SaveToCollectionHost /></Suspense>}
        {/* After Acompanhar: horizontal similar-people carousel (Worker /api/rec/similar-to). */}
        {session && <SimilarAfterAccompanyHost />}
        {/* Shorts and stories being published in the background — on every screen, until they finish. */}
        {session?.user?.id && <PublishSlot userId={session.user.id} />}
        {/* A story opened by id over the screen the member is on — the tray's "Ver", a DM's
            story thumbnail (lib/storyOpen.ts). Draws nothing, and downloads nothing, until asked. */}
        {session && <StoryOpenHost />}
        {/* The video call in progress: full screen on its /session page, a floating window on every
            other one (lib/activeCall.ts). Draws nothing — and downloads nothing — without a call. */}
        {session && <ActiveCallHost />}
        {session && <ActivePanfiloHost />}
        {/* Five minutes before a booked session, its countdown on every screen (lib/nextSession.ts). */}
        {session && <SessionCountdownHost />}
        {/* Admin-issued photo/GPS demands lock the app until fulfilled (RLS-backed). */}
        {session && <ComplianceGate />}
      </BookingProvider>
    </ToastProvider>
  );
}

export default function App() {
  return (
    <PlatformMotionProvider>
    <QueryProvider>
      <ThemeProvider>
        <LanguageProvider>
          {/* The native app only (folded away on the web): the paths the OS asks it to open, and
              the update screen the Worker can require — inside the language provider it speaks with. */}
          {NATIVE_BUILD && <NativeShell />}
          {/* Install recommendation sheet — global.
              Provider owns the beforeinstallprompt capture + session-scoped
              visibility (see InstallPromptContext.tsx); needs no auth/session
              state, so it sits outside AuthProvider.
              Connectivity + deploy banners live in Layout (in-flow under Navbar). */}
          <InstallPromptProvider>
            <InstallPromptSheet />
            <DataSaverOffer />
            {/* HIMMIH TRIP asks before the browser does (lib/permissionAsk.ts). */}
            <PermissionAskDialog />
            {/* GA4 loads only after analytics consent; page views follow the SPA router. */}
            <CookieConsentHost />
            {/* The bank-transfer selfie, always seen: a preview with a 3-2-1 countdown (lib/transferEvidenceCapture.ts). */}
            <TransferSelfieHost />
            <AuthProvider>
              {/* Live-story rings on every Avatar — one Worker set for the session. */}
              <ActiveStoryAuthorsProvider>
              {/* The account's saved theme and language, applied from the profile the
                  session already loaded — see components/AccountPreferencesSync.tsx. */}
              <AccountPreferencesSync />
              <AppSoundAlerts />
              {/* Dev-only request/navigation accounting. Every call it makes is
                  a no-op in a production build — see lib/performance/requestMetrics.ts. */}
              <RoutePerformanceProbe />
              <AppContent />
              </ActiveStoryAuthorsProvider>
            </AuthProvider>
          </InstallPromptProvider>
        </LanguageProvider>
      </ThemeProvider>
    </QueryProvider>
    </PlatformMotionProvider>
  );
}

