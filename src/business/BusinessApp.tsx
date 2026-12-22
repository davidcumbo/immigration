import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { BusinessProvider, useBusiness } from './BusinessContext';
import { BusinessShell } from './BusinessShell';
import { BusinessDeviceHosts } from './TransferEvidence';
import { BusinessGuide } from './guide/BusinessGuide';
import { CookieConsentHost } from '../analytics/CookieConsentHost';
import { BusinessLogo, OpeningBusiness } from './Brand';
import { ErrorNote, Spinner } from './ui';
import { useBusinessT } from './i18n';
import { Landing } from './pages/Landing';
import { Callback } from './pages/Callback';
import { NotOpen } from './pages/NotOpen';
import { GetStarted } from './pages/GetStarted';
import { Overview } from './pages/Overview';
import { PlatformMotionProvider } from './motion';

/** DEV-only Painel mirror screenshots — never shipped (Vite folds import.meta.env.DEV). */
const CaseJourneyDashboardDevPreview = import.meta.env.DEV
  ? lazy(() => import('./relocation/CaseJourneyDashboardDevPreview'))
  : null;

// The first screens ship in the Business chunk; everything else loads on first visit.
const CreateOrganization = lazy(() => import('./pages/CreateOrganization').then((m) => ({ default: m.CreateOrganization })));
const Members = lazy(() => import('./pages/Members').then((m) => ({ default: m.Members })));
const OrganizationSettings = lazy(() => import('./pages/OrganizationSettings').then((m) => ({ default: m.OrganizationSettings })));
const Verification = lazy(() => import('./pages/Verification').then((m) => ({ default: m.Verification })));
const Activity = lazy(() => import('./pages/Activity').then((m) => ({ default: m.Activity })));
const ComingSoon = lazy(() => import('./pages/ComingSoon').then((m) => ({ default: m.ComingSoon })));
const Admin = lazy(() => import('./pages/Admin').then((m) => ({ default: m.Admin })));
const AdminVerification = lazy(() => import('./pages/AdminVerification').then((m) => ({ default: m.AdminVerification })));
const TalentHome = lazy(() => import('./talent/TalentHome').then((m) => ({ default: m.TalentHome })));
const JobEditor = lazy(() => import('./talent/JobEditor').then((m) => ({ default: m.JobEditor })));
const JobPipeline = lazy(() => import('./talent/JobPipeline').then((m) => ({ default: m.JobPipeline })));
const ApplicationView = lazy(() => import('./talent/ApplicationView').then((m) => ({ default: m.ApplicationView })));
const TalentsSearch = lazy(() => import('./talents/TalentsSearch').then((m) => ({ default: m.TalentsSearch })));
const TalentProfileView = lazy(() => import('./talents/TalentProfileView').then((m) => ({ default: m.TalentProfileView })));
const PartnersHome = lazy(() => import('./partners/PartnersHome').then((m) => ({ default: m.PartnersHome })));
const OfferEditor = lazy(() => import('./partners/OfferEditor').then((m) => ({ default: m.OfferEditor })));
const AdsHome = lazy(() => import('./adsProduct/AdsHome').then((m) => ({ default: m.AdsHome })));
const MarketHome = lazy(() => import('./market/MarketHome').then((m) => ({ default: m.MarketHome })));
const ListingEditor = lazy(() => import('./market/ListingEditor').then((m) => ({ default: m.ListingEditor })));
const ListingView = lazy(() => import('./market/ListingView').then((m) => ({ default: m.ListingView })));
const Orders = lazy(() => import('./market/Orders').then((m) => ({ default: m.Orders })));
const OrderView = lazy(() => import('./market/OrderView').then((m) => ({ default: m.OrderView })));
const PanfiloCaseDesk = lazy(() => import('./pages/PanfiloCaseDesk').then((m) => ({ default: m.PanfiloCaseDesk })));
const RelocationHome = lazy(() => import('./relocation/RelocationHome').then((m) => ({ default: m.RelocationHome })));
const RelocationCase = lazy(() => import('./relocation/RelocationCase').then((m) => ({ default: m.RelocationCase })));
const ConexoesHome = lazy(() => import('./conexoes/ConexoesHome').then((m) => ({ default: m.ConexoesHome })));
const PlanPage = lazy(() => import('./plans/PlanPage').then((m) => ({ default: m.PlanPage })));
// Panfilo.ai for business: its chat, Markdown and credits load only when it is opened (now under Advocacia).
const PanfiloPage = lazy(() => import('./panfilo/PanfiloPage').then((m) => ({ default: m.PanfiloPage })));
const AdvocaciaShell = lazy(() => import('./advocacia/AdvocaciaShell').then((m) => ({ default: m.AdvocaciaShell })));
const AdvocaciaPassaporte = lazy(() => import('./advocacia/AdvocaciaPlaceholders').then((m) => ({ default: m.AdvocaciaPassaporte })));
const AdvocaciaFormularios = lazy(() => import('./advocacia/AdvocaciaPlaceholders').then((m) => ({ default: m.AdvocaciaFormularios })));
const AdvocaciaClientes = lazy(() => import('./advocacia/AdvocaciaPlaceholders').then((m) => ({ default: m.AdvocaciaClientes })));
const Appearance = lazy(() => import('./pages/Appearance').then((m) => ({ default: m.Appearance })));
const Accessibility = lazy(() => import('./pages/Accessibility').then((m) => ({ default: m.Accessibility })));
const EducationPage = lazy(() => import('./education/EducationPage').then((m) => ({ default: m.EducationPage })));

function RelocationCaseRedirect() {
  const { id } = useParams();
  return <Navigate to={id ? `/conexoes/casos/${id}` : '/conexoes'} replace />;
}

function Page({ children }: { children: ReactNode }) {
  return <Suspense fallback={<Spinner />}>{children}</Suspense>;
}

function LegacyTalentRedirect() {
  const { pathname } = useLocation();
  const rest = pathname.replace(/^\/talent\/?/, '');
  const target = rest.startsWith('jobs/') ? `/${rest}` : rest.startsWith('applications/') ? `/jobs/${rest}` : '/jobs';
  return <Navigate to={target} replace />;
}

function BusinessRoutes() {
  const { phase, error, bootstrap, organization, refresh, can } = useBusiness();
  const { t } = useBusinessT();
  const location = useLocation();

  // The handoff landing works in every phase: it is how a signed-out tab becomes signed in.
  if (location.pathname === '/auth/callback') return <Callback />;
  if (phase === 'loading') return <OpeningBusiness />;
  if (phase === 'signed-out') return <Landing />;
  if (phase === 'error' || !bootstrap) {
    return (
      <div className="biz-root flex flex-col items-center justify-center gap-6 px-4">
        <BusinessLogo />
        <div className="w-full max-w-md"><ErrorNote message={error ?? t('error.title')} onRetry={() => { void refresh(); }} /></div>
      </div>
    );
  }
  // Rollout flag off (staff excepted) or an account that may not use Business.
  if (!bootstrap.access.is_open || bootstrap.access.blocked) return <NotOpen />;

  const isStaff = bootstrap.access.is_staff;
  // Without an organization every organization route shows onboarding; staff keep administration.
  const withOrg = (element: ReactNode) => (organization ? element : <GetStarted />);
  const allowed = (ok: boolean, element: ReactNode) => (ok ? element : <Navigate to="/" replace />);
  // HIMMIH Talent: its own flag (staff may test it while off); the database enforces both again.
  const talentOpen = bootstrap.flags['business.talent.enabled'] === true || isStaff;
  const talent = (element: ReactNode, ok = true) => withOrg(allowed(can('talent.read') && ok,
    talentOpen ? <Page>{element}</Page> : <Page><ComingSoon product="talent" /></Page>));

  // HIMMIH Partners and the HIMMIH Ads integration follow the same rule as Talent.
  const partnersOpen = bootstrap.flags['business.partners.enabled'] === true || isStaff;
  const partners = (element: ReactNode, permission: 'partners.read' | 'partners.manage' = 'partners.read') => withOrg(allowed(can(permission),
    partnersOpen ? <Page>{element}</Page> : <Page><ComingSoon product="partners" /></Page>));
  const adsOpen = bootstrap.flags['business.adsIntegration.enabled'] === true || isStaff;
  // HIMMIH BUY: the organization's shop, behind its own switch like every product.
  const marketOpen = bootstrap.flags['business.market.enabled'] === true || isStaff;
  const market = (element: ReactNode, permission: 'market.read' | 'market.manage' = 'market.read') => withOrg(allowed(can(permission),
    marketOpen ? <Page>{element}</Page> : <Page><ComingSoon product="market" /></Page>));
  // Relocation: relocation cases, behind their own switch like every product.
  const relocationOpen = bootstrap.flags['business.relocation.enabled'] === true || isStaff;
  const relocation = (element: ReactNode, permission: 'relocation.read' | 'relocation.manage' = 'relocation.read') => withOrg(allowed(can(permission),
    relocationOpen ? <Page>{element}</Page> : <Page><ComingSoon product="relocation" /></Page>));
  // Panfilo.ai for business: its own switch (staff may test it while off); the database checks role, switch and plan again.
  // Advocacia reuses this gate — same Agent, same plan — under /advocacia/*.
  const panfiloOpen = bootstrap.flags['business.panfilo.enabled'] === true || isStaff;
  const advocacia = (element: ReactNode) => withOrg(allowed(
    can('panfilo.use') && panfiloOpen,
    <Page><AdvocaciaShell>{element}</AdvocaciaShell></Page>,
  ));

  return (
    <BusinessShell>
      <Routes>
        <Route path="/" element={withOrg(<Overview />)} />
        <Route path="/new" element={<Page><CreateOrganization /></Page>} />
        {/* The account's look, and Acessibilidade (Visão, motion): for every signed-in member, with or without an organization. */}
        <Route path="/appearance" element={<Page><Appearance /></Page>} />
        <Route path="/accessibility" element={<Page><Accessibility /></Page>} />
        <Route path="/formacao" element={withOrg(<Page><EducationPage /></Page>)} />
        <Route path="/members" element={withOrg(<Page><Members /></Page>)} />
        <Route path="/organization" element={withOrg(<Page><OrganizationSettings /></Page>)} />
        <Route path="/verification" element={withOrg(allowed(can('verification.manage'), <Page><Verification /></Page>))} />
        <Route path="/activity" element={withOrg(allowed(can('audit.read'), <Page><Activity /></Page>))} />
        {/* Plans: every member sees where the organization stands; the database decides who pays. */}
        <Route path="/plan" element={withOrg(allowed(bootstrap.flags['business.plans.enabled'] === true || isStaff, <Page><PlanPage /></Page>))} />
        {/* Conexões — invites / Painel de Viagem + hired talent (outside Advocacia). */}
        <Route path="/conexoes" element={withOrg(allowed(
          (can('relocation.read') && relocationOpen) || (can('talent.read') && talentOpen),
          <Page><ConexoesHome /></Page>,
        ))} />
        <Route path="/conexoes/casos/:id" element={relocation(<RelocationCase />)} />
        {/* Advocacia — immigration practice hub (Panfilo.ai + Sala + Passaporte). Casos moved to Conexões. */}
        <Route path="/advocacia" element={<Navigate to="/advocacia/panfilo" replace />} />
        <Route path="/advocacia/panfilo" element={advocacia(<PanfiloPage />)} />
        <Route path="/advocacia/sala" element={advocacia(<PanfiloCaseDesk />)} />
        <Route path="/advocacia/casos" element={<Navigate to="/conexoes" replace />} />
        <Route path="/advocacia/casos/:id" element={<RelocationCaseRedirect />} />
        <Route path="/advocacia/passaporte" element={advocacia(<AdvocaciaPassaporte />)} />
        <Route path="/advocacia/formularios" element={advocacia(<AdvocaciaFormularios />)} />
        <Route path="/advocacia/clientes" element={advocacia(<AdvocaciaClientes />)} />
        {/* Legacy Panfilo / Relocation URLs keep working. */}
        <Route path="/panfilo" element={<Navigate to="/advocacia/panfilo" replace />} />
        <Route path="/panfilo/cases" element={<Navigate to="/advocacia/sala" replace />} />
        <Route path="/relocation" element={<Navigate to="/conexoes" replace />} />
        <Route path="/relocation/:id" element={<RelocationCaseRedirect />} />
        <Route path="/jobs" element={talent(<TalentHome />)} />
        <Route path="/jobs/new" element={talent(<JobEditor />, can('talent.manage'))} />
        <Route path="/jobs/:id" element={talent(<JobPipeline />)} />
        <Route path="/jobs/:id/edit" element={talent(<JobEditor />, can('talent.manage'))} />
        <Route path="/jobs/applications/:id" element={talent(<ApplicationView />)} />
        <Route path="/talents" element={talent(<TalentsSearch />)} />
        <Route path="/talents/:id" element={talent(<TalentProfileView />)} />
        {/* The jobs area was "Talent" (/talent/…) before Talents existed: old links still land. */}
        <Route path="/talent/*" element={<LegacyTalentRedirect />} />
        <Route path="/market" element={market(<MarketHome />)} />
        <Route path="/market/new" element={market(<ListingEditor />, 'market.manage')} />
        <Route path="/market/orders" element={market(<Orders />)} />
        <Route path="/market/orders/:id" element={market(<OrderView />)} />
        <Route path="/market/:id" element={market(<ListingView />)} />
        <Route path="/market/:id/edit" element={market(<ListingEditor />, 'market.manage')} />
        <Route path="/partners" element={partners(<PartnersHome />)} />
        <Route path="/partners/offers/new" element={partners(<OfferEditor />, 'partners.manage')} />
        <Route path="/partners/offers/:id" element={partners(<OfferEditor />, 'partners.manage')} />
        <Route path="/ads" element={withOrg(allowed(can('ads.link'), <Page>{adsOpen ? <AdsHome /> : <ComingSoon product="ads" />}</Page>))} />
        <Route path="/admin" element={isStaff ? <Page><Admin /></Page> : <Navigate to="/" replace />} />
        <Route path="/admin/verifications/:id" element={isStaff ? <Page><AdminVerification /></Page> : <Navigate to="/" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BusinessShell>
  );
}

function BusinessAppBody() {
  const location = useLocation();
  // Auth-free fixture of CaseJourneyDashboard for local screenshots (excl. chat / Programs).
  if (import.meta.env.DEV && CaseJourneyDashboardDevPreview && location.pathname === '/dev/case-painel') {
    return (
      <Suspense fallback={<div className="biz-root min-h-screen" aria-busy="true" />}>
        <CaseJourneyDashboardDevPreview />
      </Suspense>
    );
  }
  return (
    <BusinessProvider>
      {/* HIMMIH TRIP's own question before the browser's, and the bank-transfer selfie countdown (src/transferEvidence/). */}
      <BusinessDeviceHosts />
      {/* The first-visit guide (src/guide/; docs/guia-primeira-vez.md): nothing is downloaded once it is done. */}
      <BusinessGuide />
      {/* Same consent-gated Analytics as HIMMIH; Business never loads the social shell. */}
      <CookieConsentHost />
      <BusinessRoutes />
    </BusinessProvider>
  );
}

export function BusinessApp() {
  return (
    <PlatformMotionProvider>
      <BusinessAppBody />
    </PlatformMotionProvider>
  );
}
