import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AdsProvider, useAds } from './AdsContext';
import { AdsManagerShell } from './AdsManagerShell';
import { AdsLogo, OpeningAds } from './Brand';
import { ErrorNote, Spinner } from './ui';
import { useAdsT } from './i18n';
import { Landing } from './pages/Landing';
import { Callback } from './pages/Callback';
import { GetStarted } from './pages/GetStarted';
import { Overview } from './pages/Overview';
import { Campaigns } from './pages/Campaigns';
import { PlatformMotionProvider } from './motion';
import { AdsDeviceHosts } from './components/TransferEvidence';
import { AdsGuide } from './guide/AdsGuide';
import { CookieConsentHost } from '../analytics/CookieConsentHost';

// The first screens a signed-in advertiser sees ship in the Ads chunk; everything heavier
// (builder, admin, billing, reports) loads on first visit.
const CampaignDetail = lazy(() => import('./pages/CampaignDetail').then((m) => ({ default: m.CampaignDetail })));
const CampaignBuilder = lazy(() => import('./pages/CampaignBuilder').then((m) => ({ default: m.CampaignBuilder })));
const AdSets = lazy(() => import('./pages/AdSets').then((m) => ({ default: m.AdSets })));
const AdsList = lazy(() => import('./pages/AdsList').then((m) => ({ default: m.AdsList })));
const Creatives = lazy(() => import('./pages/Creatives').then((m) => ({ default: m.Creatives })));
const Audiences = lazy(() => import('./pages/Audiences').then((m) => ({ default: m.Audiences })));
const Leads = lazy(() => import('./pages/Leads').then((m) => ({ default: m.Leads })));
const Reports = lazy(() => import('./pages/Reports').then((m) => ({ default: m.Reports })));
const Billing = lazy(() => import('./pages/Billing').then((m) => ({ default: m.Billing })));
const Team = lazy(() => import('./pages/Team').then((m) => ({ default: m.Team })));
const Verification = lazy(() => import('./pages/Verification').then((m) => ({ default: m.Verification })));
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));
const Help = lazy(() => import('./pages/Help').then((m) => ({ default: m.Help })));
const EducationPage = lazy(() => import('./education/EducationPage').then((m) => ({ default: m.EducationPage })));
const AppearancePage = lazy(() => import('./pages/Appearance').then((m) => ({ default: m.AppearancePage })));
const AccessibilityPage = lazy(() => import('./pages/Accessibility').then((m) => ({ default: m.AccessibilityPage })));
const Admin = lazy(() => import('./pages/Admin').then((m) => ({ default: m.Admin })));

function Page({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Spinner />}>{children}</Suspense>;
}

function AdsRoutes() {
  const { phase, error, bootstrap, account, refresh } = useAds();
  const { t } = useAdsT();
  const location = useLocation();

  // The handoff landing works in every phase: it is how a signed-out tab becomes signed in.
  if (location.pathname === '/auth/callback') return <Callback />;
  if (phase === 'loading') return <OpeningAds />;
  if (phase === 'signed-out') return <Landing />;
  if (phase === 'error' || !bootstrap) {
    return (
      <div className="ads-root flex flex-col items-center justify-center gap-6 px-4">
        <AdsLogo />
        <div className="w-full max-w-md"><ErrorNote message={error ?? t('error.title')} onRetry={() => { void refresh(); }} /></div>
      </div>
    );
  }

  const isStaff = bootstrap.access.is_staff;
  // One route tree. Without an advertiser account every manager route shows onboarding
  // (create an account or accept an invitation); staff can still reach administration.
  const withAccount = (element: ReactNode) => (account ? element : <GetStarted />);

  return (
    <AdsManagerShell>
      <Routes>
        <Route path="/" element={withAccount(<Overview />)} />
        <Route path="/overview" element={<Navigate to="/" replace />} />
        <Route path="/get-started" element={<GetStarted />} />
        <Route path="/campaigns" element={withAccount(<Campaigns />)} />
        <Route path="/campaigns/new" element={withAccount(<Page><CampaignBuilder /></Page>)} />
        <Route path="/campaigns/:id" element={withAccount(<Page><CampaignDetail /></Page>)} />
        <Route path="/campaigns/:id/edit" element={withAccount(<Page><CampaignBuilder /></Page>)} />
        <Route path="/ad-sets" element={withAccount(<Page><AdSets /></Page>)} />
        <Route path="/ads" element={withAccount(<Page><AdsList /></Page>)} />
        <Route path="/creatives" element={withAccount(<Page><Creatives /></Page>)} />
        <Route path="/audiences" element={withAccount(<Page><Audiences /></Page>)} />
        <Route path="/leads" element={withAccount(<Page><Leads /></Page>)} />
        <Route path="/reports" element={withAccount(<Page><Reports /></Page>)} />
        <Route path="/billing" element={withAccount(<Page><Billing /></Page>)} />
        <Route path="/team" element={withAccount(<Page><Team /></Page>)} />
        <Route path="/verification" element={withAccount(<Page><Verification /></Page>)} />
        <Route path="/settings" element={withAccount(<Page><SettingsPage /></Page>)} />
        <Route path="/help" element={<Page><Help /></Page>} />
        <Route path="/formacao" element={withAccount(<Page><EducationPage /></Page>)} />
        {/* The account's look, and Acessibilidade (Visão, motion): for every signed-in member, with or without an advertiser account. */}
        <Route path="/appearance" element={<Page><AppearancePage /></Page>} />
        <Route path="/accessibility" element={<Page><AccessibilityPage /></Page>} />
        <Route path="/admin" element={isStaff ? <Page><Admin /></Page> : <Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AdsManagerShell>
  );
}

export function AdsApp() {
  return (
    <PlatformMotionProvider>
      <AdsProvider>
        {/* HIMMIH TRIP's own question before the browser's, and the bank-transfer selfie countdown (src/transferEvidence/). */}
        <AdsDeviceHosts />
        {/* The first-visit guide (src/guide/; docs/guia-primeira-vez.md): nothing is downloaded once it is done. */}
        <AdsGuide />
        {/* Same consent-gated Analytics as HIMMIH; Ads never loads the social shell. */}
        <CookieConsentHost />
        <AdsRoutes />
      </AdsProvider>
    </PlatformMotionProvider>
  );
}
