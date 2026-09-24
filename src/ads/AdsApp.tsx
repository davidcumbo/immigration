import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AdsProvider, useAds } from './AdsContext';
import { Shell, AdsLogo } from './Shell';
import { ErrorNote, Spinner } from './ui';
import { Landing } from './pages/Landing';
import { Callback } from './pages/Callback';
import { GetStarted } from './pages/GetStarted';
import { Overview } from './pages/Overview';
import { Campaigns } from './pages/Campaigns';

// The first screens a signed-in advertiser sees ship in the Ads chunk; everything heavier
// (builder, admin, billing, reports) loads on first visit.
const CampaignDetail = lazy(() => import('./pages/CampaignDetail').then((m) => ({ default: m.CampaignDetail })));
const CampaignBuilder = lazy(() => import('./pages/CampaignBuilder').then((m) => ({ default: m.CampaignBuilder })));
const Creatives = lazy(() => import('./pages/Creatives').then((m) => ({ default: m.Creatives })));
const Reports = lazy(() => import('./pages/Reports').then((m) => ({ default: m.Reports })));
const Billing = lazy(() => import('./pages/Billing').then((m) => ({ default: m.Billing })));
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })));
const Admin = lazy(() => import('./pages/Admin').then((m) => ({ default: m.Admin })));

function Loading() {
  return <div className="ads-root flex items-center justify-center"><Spinner /></div>;
}

function Page({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Spinner />}>{children}</Suspense>;
}

function AdsRoutes() {
  const { phase, error, bootstrap, account, refresh } = useAds();
  const location = useLocation();

  // The handoff landing works in every phase: it is how a signed-out tab becomes signed in.
  if (location.pathname === '/auth/callback') return <Callback />;
  if (phase === 'loading') return <Loading />;
  if (phase === 'signed-out') return <Landing />;
  if (phase === 'error' || !bootstrap) {
    return (
      <div className="ads-root flex flex-col items-center justify-center gap-6 px-4">
        <AdsLogo />
        <div className="w-full max-w-md"><ErrorNote message={error ?? 'Something went wrong.'} onRetry={() => { void refresh(); }} /></div>
      </div>
    );
  }

  const isStaff = bootstrap.access.is_staff;
  // One route tree. Without an advertiser account every manager route shows onboarding
  // (create an account or accept an invitation); staff can still reach administration.
  const withAccount = (element: ReactNode) => (account ? element : <GetStarted />);

  return (
    <Shell>
      <Routes>
        <Route path="/" element={account ? <Navigate to="/overview" replace /> : <GetStarted />} />
        <Route path="/overview" element={withAccount(<Overview />)} />
        <Route path="/get-started" element={<GetStarted />} />
        <Route path="/campaigns" element={withAccount(<Campaigns />)} />
        <Route path="/campaigns/new" element={withAccount(<Page><CampaignBuilder /></Page>)} />
        <Route path="/campaigns/:id" element={withAccount(<Page><CampaignDetail /></Page>)} />
        <Route path="/campaigns/:id/edit" element={withAccount(<Page><CampaignBuilder /></Page>)} />
        <Route path="/creatives" element={withAccount(<Page><Creatives /></Page>)} />
        <Route path="/reports" element={withAccount(<Page><Reports /></Page>)} />
        <Route path="/billing" element={withAccount(<Page><Billing /></Page>)} />
        <Route path="/settings" element={withAccount(<Page><SettingsPage /></Page>)} />
        <Route path="/admin" element={isStaff ? <Page><Admin /></Page> : <Navigate to="/overview" replace />} />
        <Route path="*" element={<Navigate to="/overview" replace />} />
      </Routes>
    </Shell>
  );
}

export function AdsApp() {
  return (
    <AdsProvider>
      <AdsRoutes />
    </AdsProvider>
  );
}
