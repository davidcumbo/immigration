import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CalendarDays,
  ChevronRight,
  FileText,
  HandCoins,
  HandHeart,
  LayoutDashboard,
  MapPin,
  MessageSquare,
  ScrollText,
  ShieldAlert,
  UserCog,
  Users,
} from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useCommunityContext } from '../../hooks/queries/useCommunityManagement';
import { visibleTabs, type CommunityTab } from '../../lib/communityPermissions';
import { PageHeader } from '../ui/PageHeader';
import { UiField, UiShell, UiTabStrip } from '../ui/Surface';
import '../ui/listRows.css';
import { ForbiddenState, ListRow, RowsSkeleton, SectionCard } from './CommunityShared';
import { CommunityOverviewTab } from './CommunityOverviewTab';
import { CommunityMembersTab } from './CommunityMembersTab';
import { CommunityTeamTab } from './CommunityTeamTab';
import { CommunityCitiesTab } from './CommunityCitiesTab';
import { CommunityEventsTab } from './CommunityEventsTab';
import { CommunityContributionsTab } from './CommunityContributionsTab';
import { CommunityHelpTab } from './CommunityHelpTab';
import { CommunityCommunicationsTab } from './CommunityCommunicationsTab';
import { CommunityIncidentsTab } from './CommunityIncidentsTab';
import { CommunityReportsTab } from './CommunityReportsTab';
import { CommunityAuditTab } from './CommunityAuditTab';
import type { CommunityScopeState } from './types';
import { useScreenBack } from '../../hooks/useGoBack';

/**
 * Community Management — the tab nav, scope picker and the ten tab panels.
 *
 * Shared between the standalone `/community-management` route (country/city
 * leaders and organizers reach it directly, `embedded=false`, its own
 * PageHeader with a back button) and the platform admin's own panel, which
 * slots this in as one more tab (`embedded=true`) below a title/description
 * row AdminPage already renders itself — a second PageHeader there would be a
 * second back button and a second "Gestão de Comunidade" heading stacked on
 * top of the first.
 *
 * On its own page it is laid out as Settings is (the owner, 2026-11-01): the entry screen is a card with
 * who and where you are looking as, the overview's figures grouped under a heading, and one list of the
 * sections; each row opens its own screen (`?tab=`) whose bar comes back to the entry.
 *
 * The route guard here is UX, not security either way: nothing is fetched
 * until community_context() has come back from the server, and every tab
 * talks exclusively to SECURITY DEFINER RPCs that re-derive the caller's role
 * and scope from database state. A platform admin reaching this tab already
 * cleared AdminPage's own `isAdmin` check; RLS still applies inside every RPC
 * regardless of which shell rendered this component.
 *
 * Two more props exist for the deepest embedding: the platform admin reaches
 * this from inside a specific country's own Leadership detail page
 * (AdminLeadershipCountryDetail), where the country is already fixed by that
 * page's own navigation. `forcedCountryId`/`forcedCountryName` pin the scope
 * to it and hide this panel's own country picker (there is nothing left to
 * pick). `useUrlState=false` is required alongside it: that host page sits
 * inside AdminPage, which already owns the URL's `?tab=` param for its own
 * sidebar section — sharing the key would mean opening a community sub-tab
 * here silently navigates AdminPage's sidebar away from Leadership. With it
 * false, the tab/country selection this panel makes lives in local state
 * instead, same as AdminLeadershipTab's own country drill-down already does.
 */
export function CommunityManagementPanel({
  embedded = false,
  useUrlState = true,
  forcedCountryId,
  forcedCountryName,
}: {
  embedded?: boolean;
  useUrlState?: boolean;
  forcedCountryId?: string;
  forcedCountryName?: string | null;
}) {
  const { t } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();
  const screenBack = useScreenBack();
  const [localTab, setLocalTab] = useState<CommunityTab | null>(null);
  const [localCountry, setLocalCountry] = useState('');
  const { data: context, isLoading, error } = useCommunityContext();

  const tabs = useMemo(() => visibleTabs(context), [context]);
  const requestedTab = useUrlState ? (searchParams.get('tab') as CommunityTab | null) : localTab;
  const activeTab: CommunityTab | null =
    requestedTab && tabs.includes(requestedTab) ? requestedTab : tabs[0] ?? null;

  // A Global Admin picks a country; everyone else is pinned to the scope the
  // server issued and the parameter is ignored entirely.
  const requestedCountry = useUrlState ? searchParams.get('country') : localCountry;
  const scope: CommunityScopeState = useMemo(() => {
    if (forcedCountryId) {
      return { countryId: forcedCountryId, countryName: forcedCountryName ?? null, city: null };
    }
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
  }, [context, requestedCountry, forcedCountryId, forcedCountryName]);

  // Keep the URL honest about which tab is actually open — only meaningful
  // when this panel owns `?tab=` in the first place.
  useEffect(() => {
    if (!useUrlState) return;
    if (!activeTab || requestedTab === activeTab) return;
    const next = new URLSearchParams(searchParams);
    next.set('tab', activeTab);
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useUrlState, activeTab, requestedTab]);

  if (isLoading) {
    const skeleton = (
      <div className="ui-list-page">
        <SectionCard title={t('cmVisualSummary')}><RowsSkeleton rows={5} /></SectionCard>
      </div>
    );
    if (embedded) return skeleton;
    return (
      <UiShell className="settings-shell pb-16">
        <PageHeader backTo="/" title={t('communityManagement')} />
        {skeleton}
      </UiShell>
    );
  }

  // Members, banned accounts and anonymous visitors never see management data:
  // the context call returns an empty permission set for them and nothing else
  // has been requested at this point. A platform admin always has every tab
  // (visibleTabs grants global_admin all of them), so this branch is reachable
  // in the embedded shell only if the context call itself fails.
  if (error || !context || tabs.length === 0) {
    const forbidden = <ForbiddenState title={t('cmNoAccessTitle')} message={t('cmNoAccessBody')} />;
    if (embedded) return forbidden;
    return (
      <UiShell className="settings-shell pb-16">
        <PageHeader backTo="/" title={t('communityManagement')} />
        {forbidden}
      </UiShell>
    );
  }

  const roleLabel =
    context.role === 'global_admin' ? t('cmRoleGlobalAdmin') :
    context.role === 'country_leader' ? t('cmRoleCountryLeader') :
    context.role === 'city_leader' ? t('cmRoleCityLeader') : t('cmRoleOrganizer');

  const scopeLabel = [scope.city, scope.countryName].filter(Boolean).join(', ');

  const tabLabels: Record<CommunityTab, string> = {
    overview: t('cmTabOverview'),
    members: t('cmTabMembers'),
    team: t('cmTabTeam'),
    cities: t('cmTabCities'),
    events: t('cmTabEvents'),
    contributions: t('cmTabContributions'),
    help: t('cmTabHelp'),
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
    help: HandHeart,
    communications: MessageSquare,
    incidents: ShieldAlert,
    reports: FileText,
    audit: ScrollText,
  };

  const selectTab = (tab: CommunityTab) => {
    if (!useUrlState) { setLocalTab(tab); return; }
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next);
  };

  const selectCountry = (countryId: string) => {
    if (!useUrlState) { setLocalCountry(countryId); return; }
    const next = new URLSearchParams(searchParams);
    if (countryId) next.set('country', countryId);
    else next.delete('country');
    setSearchParams(next);
  };

  const tabProps = { context, scope };
  const homeTab = tabs[0];

  // What the overview's figures count lives in these sections: a figure opens its own screen.
  const links: Partial<Record<CommunityTab, () => void>> = {};
  for (const tab of tabs) if (tab !== homeTab) links[tab] = () => selectTab(tab);

  // Nothing left to pick when the host page has already fixed the country.
  const countryPicker = !forcedCountryId && context.role === 'global_admin';

  // Who and where the figures below are read as — a Global Admin chooses the country here.
  const summary = (
    <div className="ui-list-page pb-2.5">
      <section className="ui-card">
        <ListRow
          title={t('cmViewingAs')}
          trailing={<span className="ui-list-value ui-list-value--quiet">{roleLabel}</span>}
        />
        {countryPicker ? (
          <UiField label={t('country')}>
            <select
              value={scope.countryId ?? ''}
              onChange={(e) => selectCountry(e.target.value)}
              aria-label={t('cmSelectCountry')}
            >
              <option value="">{t('cmGlobalScope')}</option>
              {context.countries.map((country) => (
                <option key={country.id} value={country.id}>{country.name}</option>
              ))}
            </select>
          </UiField>
        ) : scopeLabel && (
          <ListRow
            title={t('country')}
            trailing={<span className="ui-list-value ui-list-value--quiet">{scopeLabel}</span>}
          />
        )}
      </section>
    </div>
  );

  const content = (
    <>
      {activeTab === 'overview' && <CommunityOverviewTab {...tabProps} links={links} />}
      {activeTab === 'members' && <CommunityMembersTab {...tabProps} />}
      {activeTab === 'team' && <CommunityTeamTab {...tabProps} />}
      {activeTab === 'cities' && <CommunityCitiesTab {...tabProps} />}
      {activeTab === 'events' && <CommunityEventsTab {...tabProps} />}
      {activeTab === 'contributions' && <CommunityContributionsTab {...tabProps} />}
      {activeTab === 'help' && <CommunityHelpTab {...tabProps} />}
      {activeTab === 'communications' && <CommunityCommunicationsTab {...tabProps} />}
      {activeTab === 'incidents' && <CommunityIncidentsTab {...tabProps} />}
      {activeTab === 'reports' && <CommunityReportsTab {...tabProps} />}
      {activeTab === 'audit' && <CommunityAuditTab {...tabProps} />}
    </>
  );

  // Embedded, AdminPage owns the title: this is the summary, the tabs as one sliding row, the tab.
  if (embedded) {
    return (
      <div>
        {summary}
        <UiTabStrip
          label={t('communityManagement')}
          tabs={tabs.map((tab) => ({ id: tab, label: tabLabels[tab] }))}
          value={activeTab ?? homeTab}
          onChange={selectTab}
        />
        {content}
      </div>
    );
  }

  // On its own page each section is its own screen, and the first is the entry (the owner, 2026-10-24).
  const onEntry = activeTab === homeTab;
  return (
    <UiShell className="settings-shell pb-16">
      {onEntry ? (
        <PageHeader backTo="/" title={t('communityManagement')} />
      ) : (
        <PageHeader onBack={() => (useUrlState ? screenBack(() => selectTab(homeTab)) : selectTab(homeTab))} title={tabLabels[activeTab ?? homeTab]} />
      )}
      {onEntry && summary}
      {content}

      {onEntry && tabs.length > 1 && (
        <div className="ui-list-page mt-[22px] !pt-0">
          <section>
            <h2 className="ui-list-heading">{t('hubYourTools')}</h2>
            <nav className="ui-card" aria-label={t('communityManagement')}>
              {tabs.filter((tab) => tab !== homeTab).map((tab) => {
                const TabIcon = tabIcons[tab];
                return (
                  <button key={tab} type="button" className="ui-list-row" onClick={() => selectTab(tab)}>
                    <TabIcon className="ui-list-icon" />
                    <span className="ui-list-main ui-list-title">{tabLabels[tab]}</span>
                    <ChevronRight className="ui-list-chevron" aria-hidden="true" />
                  </button>
                );
              })}
            </nav>
          </section>
        </div>
      )}
    </UiShell>
  );
}
