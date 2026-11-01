import React from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { useCommunityOverview } from '../../hooks/queries/useCommunityManagement';
import type { CommunityTab } from '../../lib/communityPermissions';
import { UiEmptyState } from '../ui/Surface';
import type { CommunityScopeState } from './types';
import { FactRows, RowsSkeleton, SectionCard } from './CommunityShared';
import { formatMoney } from '../../lib/money';

/**
 * The community's figures, as the entry of Settings draws its groups: a heading, then one card of rows with
 * the name on the left and the number on the right. A row opens the screen that holds what it counts when
 * the host gives it a way there (`links`, by tab); the staff console shows the same rows without one.
 */
export function CommunityOverviewTab({
  scope,
  links,
}: {
  scope: CommunityScopeState;
  links?: Partial<Record<CommunityTab, () => void>>;
}) {
  const { t, language } = useLanguage();
  const { data, isLoading, error } = useCommunityOverview(scope.countryId, scope.city);

  if (isLoading) {
    return (
      <div className="ui-list-page">
        <SectionCard title={t('cmVisualSummary')}><RowsSkeleton rows={5} /></SectionCard>
      </div>
    );
  }

  if (error || !data) {
    return <UiEmptyState title={t('cmForbidden')} />;
  }

  const rate = data.attendance_rate === null ? '—' : `${data.attendance_rate}%`;
  const activeSharePct = data.total_members > 0
    ? Math.round((data.active_members / data.total_members) * 100)
    : null;
  const numberFormatter = new Intl.NumberFormat(language);
  const figure = (value: number) => numberFormatter.format(value);

  return (
    <div className="ui-list-page">
      <SectionCard title={t('cmVisualSummary')}>
        <FactRows
          rows={[
            { label: t('cmTotalMembers'), value: figure(data.total_members), onOpen: links?.members },
            { label: t('cmActiveMembers'), value: figure(data.active_members), hint: activeSharePct === null ? undefined : `${activeSharePct}%`, onOpen: links?.members },
            { label: t('cmNewThisMonth'), value: figure(data.new_members_this_month), onOpen: links?.members },
            { label: t('cmCitiesCount'), value: figure(data.cities), onOpen: links?.cities },
            { label: t('cmUpcomingEvents'), value: figure(data.upcoming_events), onOpen: links?.events },
            { label: t('cmPastEvents'), value: figure(data.past_events), onOpen: links?.events },
            { label: t('cmCommunityLeaders'), value: figure(data.community_leaders), onOpen: links?.team },
            { label: t('cmOrganizersCount'), value: figure(data.organizers), onOpen: links?.team },
          ]}
        />
      </SectionCard>

      <SectionCard title={t('cmTabEvents')}>
        {/* Three separate measures, deliberately never merged into one number. */}
        <FactRows
          rows={[
            { label: t('cmConfirmedParticipants'), value: figure(data.confirmed_participants), onOpen: links?.events },
            {
              label: t('cmContributions'),
              value: data.contributions_tracked ? figure(data.confirmed_contributions ?? 0) : '—',
              // The count and the money are different things; the money stays split per currency so
              // nothing is summed across them.
              hint: !data.contributions_tracked
                ? t('cmContributionsUnavailable')
                : (data.contribution_totals ?? []).length === 0
                  ? '—'
                  : data.contribution_totals.map((row) => formatMoney(row.total, row.currency, language)).join(' · '),
              onOpen: links?.contributions,
            },
            { label: t('cmQrAttendances'), value: figure(data.qr_attendances), hint: `${t('cmAttendanceRate')}: ${rate}`, accent: true, onOpen: links?.events },
          ]}
        />
        <p className="ui-row-desc px-4 pb-3">{t('cmConceptsNote')}</p>
      </SectionCard>
    </div>
  );
}
