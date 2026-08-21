import React, { useEffect, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CalendarDays,
  FileText,
  HandCoins,
  LayoutDashboard,
  MapPin,
  MessageSquare,
  PlusCircle,
  ScrollText,
  ShieldAlert,
  UserCog,
  Users,
  Users2,
} from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useCommunityContext } from '../hooks/queries/useCommunityManagement';
import { visibleTabs, type CommunityTab } from '../lib/communityPermissions';
import { PageHeader } from '../components/ui/PageHeader';
import { filterSelectClassName } from '../components/ui/PageFilters';
import { ForbiddenState, StatCardSkeleton, primaryButtonClass } from '../components/community/CommunityShared';
import { CommunityOverviewTab } from '../components/community/CommunityOverviewTab';
import { CommunityMembersTab } from '../components/community/CommunityMembersTab';
import { CommunityTeamTab } from '../components/community/CommunityTeamTab';
import { CommunityCitiesTab } from '../components/community/CommunityCitiesTab';
import { CommunityEventsTab } from '../components/community/CommunityEventsTab';
import { CommunityContributionsTab } from '../components/community/CommunityContributionsTab';
import { CommunityCommunicationsTab } from '../components/community/CommunityCommunicationsTab';
import { CommunityIncidentsTab } from '../components/community/CommunityIncidentsTab';
import { CommunityReportsTab } from '../components/community/CommunityReportsTab';
import { CommunityAuditTab } from '../components/community/CommunityAuditTab';
import type { CommunityScopeState } from '../components/community/types';

/**
 * Community Management.
 *
 * The route guard here is UX, not security. Nothing is fetched until
 * community_context() has come back from the server, and every tab below talks
 * exclusively to SECURITY DEFINER RPCs that re-derive the caller's role and
 * scope from database state. A hand-edited `?country=` therefore cannot widen
 * anything: the server answers 42501 and the tab renders its forbidden state.
 */
export function CommunityManagementPage() {
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: context, isLoading, error } = useCommunityContext();

  const tabs = useMemo(() => visibleTabs(context), [context]);
  const requestedTab = searchParams.get('tab') as CommunityTab | null;
  const activeTab: CommunityTab | null =
    requestedTab && tabs.includes(requestedTab) ? requestedTab : tabs[0] ?? null;

  // A Global Admin picks a country; everyone else is pinned to the scope the
  // server issued and the parameter is ignored entirely.
  const requestedCountry = searchParams.get('country');
  const scope: CommunityScopeState = useMemo(() => {
    if (!context) return { countryId: null, countryName: null, city: null };
    if (context.role === 'global_admin') {
      const match = context.countries.find((country) => country.id === requestedCountry);
      return { countryId: match?.id ?? null, countryName: match?.name ?? null, city: null };
    }
    return {
      countryId: context.countryId,
      countryName: context.countryName,
      city: context.city,
    };
  }, [context, requestedCountry]);

  // Keep the URL honest about which tab is actually open.
  useEffect(() => {
    if (!activeTab || requestedTab === activeTab) return;
    const next = new URLSearchParams(searchParams);
    next.set('tab', activeTab);
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, requestedTab]);

  if (isLoading) {
    return (
      <div className="max-w-7xl mx-auto px-1 sm:px-4 pb-24 bg-background min-h-screen text-foreground">
        <PageHeader
          backTo="/"
          icon={<Users2 className="text-accent shrink-0" size={28} />}
          title={t('communityManagement')}
          subtitle={<span className="inline-block h-4 w-40 animate-pulse rounded-sm bg-surface-2" />}
        />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => <StatCardSkeleton key={i} />)}
        </div>
      </div>
    );
  }

  // Members, banned accounts and anonymous visitors never see management data:
  // the context call returns an empty permission set for them and nothing else
  // has been requested at this point.
  if (error || !context || tabs.length === 0) {
    return (
      <div className="bg-background min-h-screen text-foreground">
        <ForbiddenState title={t('cmNoAccessTitle')} message={t('cmNoAccessBody')} />
      </div>
    );
  }

  const roleLabel =
    context.role === 'global_admin' ? t('cmRoleGlobalAdmin') :
    context.role === 'country_leader' ? t('cmRoleCountryLeader') :
    context.role === 'city_leader' ? t('cmRoleCityLeader') : t('cmRoleOrganizer');

  const scopeLabel = [scope.city, scope.countryName].filter(Boolean).join(', ');

  // Mirrors CreateEventPage's own gate (admin / leader / coordinator). It is UX
  // only — the page re-checks, and the events RLS policies decide for real.
  const canCreateEvent =
    context.role === 'global_admin' ||
    context.role === 'country_leader' ||
    context.role === 'city_leader';

  const tabLabels: Record<CommunityTab, string> = {
    overview: t('cmTabOverview'),
    members: t('cmTabMembers'),
    team: t('cmTabTeam'),
    cities: t('cmTabCities'),
    events: t('cmTabEvents'),
    contributions: t('cmTabContributions'),
    communications: t('cmTabCommunications'),
    incidents: t('cmTabIncidents'),
    reports: t('cmTabReports'),
    audit: t('cmTabAudit'),
  };

  const tabIcons: Record<CommunityTab, React.ComponentType<{ size?: number; className?: string }>> = {
    overview: LayoutDashboard,
    members: Users,
    team: UserCog,
    cities: MapPin,
    events: CalendarDays,
    contributions: HandCoins,
    communications: MessageSquare,
    incidents: ShieldAlert,
    reports: FileText,
    audit: ScrollText,
  };

  const selectTab = (tab: CommunityTab) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next);
  };

  const selectCountry = (countryId: string) => {
    const next = new URLSearchParams(searchParams);
    if (countryId) next.set('country', countryId);
    else next.delete('country');
    setSearchParams(next);
  };

  const tabProps = { context, scope };

  return (
    <div className="max-w-7xl mx-auto px-1 sm:px-4 pb-24 bg-background min-h-screen text-foreground">
      <PageHeader
        backTo="/"
        icon={<Users2 className="text-accent shrink-0" size={28} />}
        title={t('communityManagement')}
        subtitle={
          <>
            <span>{t('cmViewingAs')}: {roleLabel}</span>
            {scopeLabel && (
              <>
                <span aria-hidden="true" className="text-accent">•</span>
                <span>{scopeLabel}</span>
              </>
            )}
          </>
        }
        right={
          <div className="flex flex-wrap items-center gap-2">
            {context.role === 'global_admin' && (
            <select
              value={scope.countryId ?? ''}
              onChange={(e) => selectCountry(e.target.value)}
              className={filterSelectClassName}
              aria-label={t('cmSelectCountry')}
            >
              <option value="">{t('cmGlobalScope')}</option>
              {context.countries.map((country) => (
                <option key={country.id} value={country.id}>{country.name}</option>
              ))}
            </select>
            )}
            {/* Creating an event is a leadership action, so it belongs with the
                rest of Community Management. Organizers run events they are
                assigned to but do not create them — same rule CreateEventPage
                and the events RLS policies enforce server-side. */}
            {canCreateEvent && (
              <Link to="/eventos/criar" className={primaryButtonClass}>
                <PlusCircle size={14} />
                {t('createEvent')}
              </Link>
            )}
          </div>
        }
      />

      <nav
        aria-label={t('communityManagement')}
        className="flex items-center gap-1 overflow-x-auto scrollbar-hide border-b border-border mb-8"
      >
        {tabs.map((tab) => {
          const TabIcon = tabIcons[tab];

          return (
            <button
              key={tab}
              type="button"
              onClick={() => selectTab(tab)}
              aria-current={activeTab === tab ? 'page' : undefined}
              className={`shrink-0 flex items-center gap-2 px-4 py-3 text-xs font-semibold border-b-2 -mb-px transition-colors whitespace-nowrap ${
                activeTab === tab
                  ? 'border-accent text-accent'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <TabIcon size={14} />
              <span>{tabLabels[tab]}</span>
            </button>
          );
        })}
      </nav>

      {activeTab === 'overview' && <CommunityOverviewTab {...tabProps} />}
      {activeTab === 'members' && <CommunityMembersTab {...tabProps} />}
      {activeTab === 'team' && <CommunityTeamTab {...tabProps} />}
      {activeTab === 'cities' && <CommunityCitiesTab {...tabProps} />}
      {activeTab === 'events' && <CommunityEventsTab {...tabProps} />}
      {activeTab === 'contributions' && <CommunityContributionsTab {...tabProps} />}
      {activeTab === 'communications' && <CommunityCommunicationsTab {...tabProps} />}
      {activeTab === 'incidents' && <CommunityIncidentsTab {...tabProps} />}
      {activeTab === 'reports' && <CommunityReportsTab {...tabProps} />}
      {activeTab === 'audit' && <CommunityAuditTab {...tabProps} />}
    </div>
  );
}
