import React from 'react';
import { Info } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useCommunityOverview } from '../../hooks/queries/useCommunityManagement';
import type { CommunityScopeState } from './types';
import { StatCard, StatCardSkeleton, SectionCard } from './CommunityShared';

export function CommunityOverviewTab({ scope }: { scope: CommunityScopeState }) {
  const { t } = useLanguage();
  const { data, isLoading, error } = useCommunityOverview(scope.countryId, scope.city);

  if (isLoading) {
    return (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 8 }).map((_, i) => <StatCardSkeleton key={i} />)}
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-surface border border-border rounded-sm p-8 text-center">
        <p className="text-sm font-semibold text-muted-foreground">{t('cmForbidden')}</p>
      </div>
    );
  }

  const rate = data.attendance_rate === null ? '—' : `${data.attendance_rate}%`;

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label={t('cmTotalMembers')} value={data.total_members} />
        <StatCard label={t('cmActiveMembers')} value={data.active_members} />
        <StatCard label={t('cmNewThisMonth')} value={data.new_members_this_month} />
        <StatCard label={t('cmCitiesCount')} value={data.cities} />
        <StatCard label={t('cmUpcomingEvents')} value={data.upcoming_events} />
        <StatCard label={t('cmPastEvents')} value={data.past_events} />
        <StatCard label={t('cmCommunityLeaders')} value={data.community_leaders} />
        <StatCard label={t('cmOrganizersCount')} value={data.organizers} />
      </div>

      <SectionCard
        title={t('cmTabEvents')}
        icon={<Info size={16} className="text-accent shrink-0" />}
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-border">
          {/* Three separate measures, deliberately never merged into one number. */}
          <div className="p-6">
            <div className="text-3xl font-semibold text-foreground mb-1">
              {data.confirmed_participants}
            </div>
            <div className="text-sm font-semibold text-muted-foreground">
              {t('cmConfirmedParticipants')}
            </div>
          </div>
          <div className="p-6">
            <div className="text-3xl font-semibold text-foreground mb-1">
              {data.contributions_tracked ? data.confirmed_contributions : '—'}
            </div>
            <div className="text-sm font-semibold text-muted-foreground">{t('cmContributions')}</div>
            {!data.contributions_tracked && (
              <div className="text-xs font-bold text-muted-foreground/70 mt-2">
                {t('cmContributionsUnavailable')}
              </div>
            )}
          </div>
          <div className="p-6">
            <div className="text-3xl font-semibold text-accent mb-1">{data.qr_attendances}</div>
            <div className="text-sm font-semibold text-muted-foreground">{t('cmQrAttendances')}</div>
            <div className="text-xs font-bold text-muted-foreground/70 mt-2">
              {t('cmAttendanceRate')}: {rate}
            </div>
          </div>
        </div>
        <p className="px-6 pb-6 text-xs font-bold text-muted-foreground/70 leading-relaxed">
          {t('cmConceptsNote')}
        </p>
      </SectionCard>
    </div>
  );
}
