import React, { Suspense, lazy, useCallback, useEffect, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, Users, Calendar, Package, MessageSquare, Image as ImageIcon,
  Wallet, BarChart2, Building2, ExternalLink, Settings as SettingsIcon,
  BadgeCheck, MapPin, Loader2,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { QUERY_TIMING } from '../lib/queryPolicy';
import { HUB_SECTIONS, isHubSection, type HubSection } from '../lib/professionalHub';
import { StatusBadge } from '../components/hub/HubPrimitives';
import { PageHeader } from '../components/ui/PageHeader';

// Sections are code-split: opening the Hub loads Overview, not Analytics,
// Finance and the whole CRM. Each section fetches its own data when mounted.
const OverviewSection = lazy(() => import('../components/hub/OverviewSection'));
const ClientsSection = lazy(() => import('../components/hub/ClientsSection'));
const ScheduleSection = lazy(() => import('../components/hub/ScheduleSection'));
const ServicesSection = lazy(() => import('../components/hub/ServicesSection'));
const MessagesSection = lazy(() => import('../components/hub/MessagesSection'));
const ContentSection = lazy(() => import('../components/hub/ContentSection'));
const FinanceSection = lazy(() => import('../components/hub/FinanceSection'));
const AnalyticsSection = lazy(() => import('../components/hub/AnalyticsSection'));
const MyPageSection = lazy(() => import('../components/hub/MyPageSection'));

export interface HubBusinessProfile {
  id: string;
  name: string | null;
  business_name: string | null;
  categories: string[] | null;
  is_verified: boolean | null;
  public_id: string | null;
  logo_url: string | null;
  address: string | null;
  status: string | null;
}

const SECTION_META: Record<HubSection, { icon: React.ComponentType<{ size?: number; className?: string }>; labelKey: string; fallback: string }> = {
  overview: { icon: LayoutDashboard, labelKey: 'hubNavOverview', fallback: 'Visão geral' },
  clients: { icon: Users, labelKey: 'hubNavClients', fallback: 'Clientes' },
  schedule: { icon: Calendar, labelKey: 'hubNavSchedule', fallback: 'Agenda' },
  services: { icon: Package, labelKey: 'hubNavServices', fallback: 'Serviços' },
  messages: { icon: MessageSquare, labelKey: 'hubNavMessages', fallback: 'Mensagens' },
  content: { icon: ImageIcon, labelKey: 'hubNavContent', fallback: 'Conteúdo' },
  finance: { icon: Wallet, labelKey: 'hubNavFinance', fallback: 'Finanças' },
  analytics: { icon: BarChart2, labelKey: 'hubNavAnalytics', fallback: 'Análises' },
  mypage: { icon: Building2, labelKey: 'hubNavMyPage', fallback: 'A minha página' },
};

export function useHubBusinessProfile() {
  const { user } = useAuth();
  return useQuery<HubBusinessProfile | null>({
    // Shares its cache entry with the personal dashboard's lookup so switching
    // between them never refetches the same row.
    queryKey: ['business-profile', user?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('business_profiles')
        .select('id, name, business_name, categories, is_verified, public_id, logo_url, address, status')
        .eq('owner_id', user!.id)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as HubBusinessProfile | null;
    },
    enabled: !!user?.id,
    staleTime: QUERY_TIMING.stableStaleTime,
  });
}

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
  const navigate = useNavigate();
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
  const goToSection = useCallback(
    (next: HubSection) => {
      const params = new URLSearchParams(searchParams);
      if (next === 'overview') params.delete('section');
      else params.set('section', next);
      setSearchParams(params);
    },
    [searchParams, setSearchParams],
  );

  const displayName = business.name || business.business_name || (t('business') || 'Negócio');
  const category = useMemo(() => {
    const list = business.categories;
    if (!Array.isArray(list) || list.length === 0) return null;
    return list.slice(0, 2).join(' · ');
  }, [business.categories]);

  const publicHref = `/specialists/${business.id}`;

  return (
    // overflow-x-hidden is the backstop: no section may ever scroll the page
    // sideways on a 320px phone, whatever a long client name or price does.
    <div className="ui-page min-h-screen bg-background text-foreground overflow-x-hidden">
      <div className="max-w-7xl mx-auto px-3 sm:px-4 pb-16">
        <PageHeader backTo="/" title={displayName} />
        {/* One identity for the workspace. No second "Dashboard" heading below. */}
        <header className="pt-4 pb-4 border-b border-border">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-sm border border-border bg-surface overflow-hidden shrink-0">
                {business.logo_url ? (
                  <img
                    src={business.logo_url}
                    alt=""
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-muted-foreground">
                    <Building2 size={20} />
                  </div>
                )}
              </div>
              <div className="min-w-0">
                <h1 className="text-base font-semibold text-foreground truncate">{displayName}</h1>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                  {category && (
                    <span className="text-xs font-bold text-muted-foreground truncate">{category}</span>
                  )}
                  {business.address && (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-muted-foreground truncate">
                      <MapPin size={11} className="shrink-0" />
                      {business.address}
                    </span>
                  )}
                  <StatusBadge
                    tone={business.is_verified ? 'accent' : 'neutral'}
                    icon={business.is_verified ? <BadgeCheck size={11} /> : undefined}
                    label={
                      business.is_verified
                        ? t('hubVerified') || 'Verificado'
                        : t('hubPendingVerification') || 'Verificação pendente'
                    }
                  />
                  {business.status && business.status !== 'active' && (
                    <StatusBadge label={t('hubPageNotPublic') || 'Página não publicada'} />
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => navigate(publicHref)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm border border-border bg-surface text-foreground text-xs font-semibold hover:bg-surface-2 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <ExternalLink size={14} />
                {t('hubViewPublicPage') || 'Ver página pública'}
              </button>
              <button
                type="button"
                onClick={() => navigate('/specialist-settings')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm border border-border bg-surface text-foreground text-xs font-semibold hover:bg-surface-2 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <SettingsIcon size={14} />
                {t('settingsLabel') || 'Definições'}
              </button>
            </div>
          </div>
        </header>

        <div className="lg:grid lg:grid-cols-12 lg:gap-6">
          {/* Horizontal rail under lg, sidebar from lg up. */}
          <nav
            aria-label={t('hubNavLabel') || 'Secções do Hub Profissional'}
            className="lg:col-span-3 xl:col-span-2 py-3 lg:py-4"
          >
            <ul className="flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible -mx-1 px-1 lg:mx-0 lg:px-0">
              {HUB_SECTIONS.map((id) => {
                const meta = SECTION_META[id];
                const Icon = meta.icon;
                const isActive = section === id;
                return (
                  <li key={id} className="shrink-0 lg:shrink">
                    <button
                      type="button"
                      onClick={() => goToSection(id)}
                      aria-current={isActive ? 'page' : undefined}
                      className={cn(
                        'w-full flex items-center gap-2 px-3 py-2 rounded-sm border text-xs font-semibold whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                        isActive
                          ? 'bg-accent/10 border-accent/20 text-accent'
                          : 'bg-transparent border-transparent text-muted-foreground hover:bg-surface-2 hover:text-foreground',
                      )}
                    >
                      <Icon size={15} className="shrink-0" />
                      {t(meta.labelKey) || meta.fallback}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>

          <main className="lg:col-span-9 xl:col-span-10 py-3 lg:py-4 min-w-0">
            <Suspense fallback={<SectionFallback />}>
              {section === 'overview' && (
                <OverviewSection business={business} onNavigate={goToSection} />
              )}
              {section === 'clients' && <ClientsSection business={business} />}
              {section === 'schedule' && <ScheduleSection business={business} />}
              {section === 'services' && <ServicesSection business={business} />}
              {section === 'messages' && <MessagesSection business={business} />}
              {section === 'content' && <ContentSection business={business} />}
              {section === 'finance' && <FinanceSection business={business} />}
              {section === 'analytics' && <AnalyticsSection business={business} />}
              {section === 'mypage' && <MyPageSection business={business} />}
            </Suspense>
          </main>
        </div>
      </div>
    </div>
  );
}

export default ProfessionalHub;
