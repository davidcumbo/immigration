import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { fillCopy } from '../lib/bookingTime';
import {
  isHubSection, useHubBusinessProfile,
  type HubSection, type HubBusinessProfile,
} from '../lib/professionalHub';
import { HUB_SECTION_META } from '../components/hub/hubSections';
import { PageHeader } from '../components/ui/PageHeader';
import '../components/ui/listRows.css';
import '../dashboard/dashboard.css';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';

// Sections are code-split: opening the Hub loads Overview, not Analytics,
// Finance and the whole CRM. Each section fetches its own data when mounted.
const OverviewSection = lazy(() => import('../components/hub/OverviewSection'));
const ClientsSection = lazy(() => import('../components/hub/ClientsSection'));
const ScheduleSection = lazy(() => import('../components/hub/ScheduleSection'));
const AvailabilitySection = lazy(() => import('../components/hub/AvailabilitySection'));
const ServicesSection = lazy(() => import('../components/hub/ServicesSection'));
const PanfiloSection = lazy(() => import('../components/hub/PanfiloSection'));
const MessagesSection = lazy(() => import('../components/hub/MessagesSection'));
const ContentSection = lazy(() => import('../components/hub/ContentSection'));
const FinanceSection = lazy(() => import('../components/hub/FinanceSection'));
const AnalyticsSection = lazy(() => import('../components/hub/AnalyticsSection'));
const MyPageSection = lazy(() => import('../components/hub/MyPageSection'));

// Both now live in the Hub's data layer (src/lib/professionalHub.ts), because
// BlogPage needs the same lookup to recognise a specialist. Re-exported here so
// the nine hub sections' `import type { HubBusinessProfile } from
// '../../pages/ProfessionalHub'` and Dashboard's import keep working unchanged.
export type { HubBusinessProfile };
export { useHubBusinessProfile };

const LEGACY_SUBTABS: Record<string, HubSection> = {
  services: 'services',
  bookings: 'schedule',
  menu: 'mypage',
};

export function legacySection(tab: string | null, sub: string | null): HubSection {
  if (tab !== 'professional') return 'overview';
  return (sub && LEGACY_SUBTABS[sub]) || 'overview';
}

function SectionFallback() {
  return (
    <div className="flex items-center justify-center py-16 text-muted-foreground">
      <Loader2 size={20} className="animate-spin" />
    </div>
  );
}

export function ProfessionalHub({ business }: { business: HubBusinessProfile }) {
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();

  const rawSection = searchParams.get('section');
  const section: HubSection = isHubSection(rawSection)
    ? rawSection
    : legacySection(searchParams.get('tab'), searchParams.get('sub'));

  // The old dashboard addressed the professional area as ?tab=professional&sub=…
  // Links, bookmarks and anything still pointing at those params land on the
  // matching Hub section instead of silently falling back to Overview.
  useEffect(() => {
    if (searchParams.get('tab') !== 'professional') return;
    const params = new URLSearchParams(searchParams);
    params.delete('tab');
    params.delete('sub');
    if (section !== 'overview') params.set('section', section);
    setSearchParams(params, { replace: true });
  }, [searchParams, section, setSearchParams]);

  // Section lives in the URL, so Back/Forward and deep links both work. `replace`
  // is deliberately false: moving between sections is navigation the user
  // expects to be able to undo with the browser Back button.
  const moveTo = useCallback(
    (next: HubSection) => {
      const params = new URLSearchParams(searchParams);
      if (next === 'overview') params.delete('section');
      else params.set('section', next);
      setSearchParams(params);
    },
    [searchParams, setSearchParams],
  );

  // A section with edits it has not saved (the Horário editor, Panfilo.ai) reports them, and leaving
  // asks first, naming the section: it unmounts on the move, and its edits would go with it without a word.
  const [sectionUnsaved, setSectionUnsaved] = useState(false);
  const [pendingSection, setPendingSection] = useState<HubSection | null>(null);
  const [panelSearchOpen, setPanelSearchOpen] = useState(false);
  const [panelQuery, setPanelQuery] = useState('');
  const goToSection = useCallback(
    (next: HubSection) => {
      if (sectionUnsaved && next !== section) setPendingSection(next);
      else moveTo(next);
    },
    [sectionUnsaved, section, moveTo],
  );
  const leaveUnsavedSection = () => {
    if (pendingSection) moveTo(pendingSection);
    setPendingSection(null);
  };

  const displayName = business.name || business.business_name || (t('business') || 'Negócio');

  // The page is the person's profile (one person, one profile — the owner, 2026-10-22): it is
  // seen there, and its professional facts are edited in the profile editor's own group.
  const publicHref = '/profile';

  const meta = HUB_SECTION_META[section];
  const onPanel = section === 'overview';

  return (
    // `overflow-x: clip` clips sideways spill on a 320px phone without becoming a scroll
    // box (unlike `overflow-x-hidden`, which can kill sticky PageHeader). One column like a
    // phone's settings: the panel lists the statistics and the tools, and each tool opens as
    // its own screen whose bar goes back to the panel (the owner, 2026-10-24: "organize o painel").
    <div className="ui-page min-h-screen bg-background text-foreground overflow-x-clip">
      <div className="hub-shell mx-auto px-1 sm:px-4 pb-16">
        {onPanel ? (
          <PageHeader
            backTo="/"
            title={t('hubPanelTitle') || 'O teu painel'}
            search={{
              open: panelSearchOpen,
              value: panelQuery,
              onValueChange: setPanelQuery,
              onOpenChange: (open) => {
                setPanelSearchOpen(open);
                if (!open) setPanelQuery('');
              },
              placeholder: t('hubCreatorSearch') || 'Search tools',
              label: t('hubCreatorSearch') || 'Search tools',
              closeLabel: t('close') || 'Close',
            }}
          />
        ) : (
          <PageHeader onBack={() => goToSection('overview')} title={t(meta.labelKey) || meta.fallback} />
        )}

        <ConfirmDialog
          open={pendingSection !== null}
          title={t('hubLeaveTitle')}
          message={fillCopy(t('hubLeaveMessage'), { section: t(meta.labelKey) || meta.fallback })}
          confirmLabel={t('hubLeaveConfirm')}
          onConfirm={leaveUnsavedSection}
          onCancel={() => setPendingSection(null)}
        />
        <main className={onPanel ? 'pt-3 min-w-0' : 'hub-dash pt-3 min-w-0'}>
          <Suspense fallback={<SectionFallback />}>
            {onPanel && (
              <OverviewSection
                business={business}
                displayName={displayName}
                publicHref={publicHref}
                onNavigate={goToSection}
                toolQuery={panelQuery}
              />
            )}
            {section === 'clients' && <ClientsSection />}
            {section === 'schedule' && <ScheduleSection />}
            {section === 'availability' && <AvailabilitySection onDirtyChange={setSectionUnsaved} />}
            {section === 'services' && <ServicesSection />}
            {section === 'panfilo' && <PanfiloSection onDirtyChange={setSectionUnsaved} onNavigate={goToSection} />}
            {section === 'messages' && <MessagesSection />}
            {section === 'content' && <ContentSection />}
            {section === 'finance' && <FinanceSection />}
            {section === 'analytics' && <AnalyticsSection />}
            {section === 'mypage' && <MyPageSection business={business} />}
          </Suspense>
        </main>
      </div>
    </div>
  );
}

export default ProfessionalHub;
