import React from 'react';
import {
  Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { BarChart3, Info } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useCommunityOverview } from '../../hooks/queries/useCommunityManagement';
import type { CommunityScopeState } from './types';
import { StatCard, StatCardSkeleton, SectionCard, formatMoney } from './CommunityShared';

// Chart tokens: the Tailwind v4 @theme block only compiles the `--color-*`
// namespace (bg-accent, text-accent, ...) — there is no bare `--accent`, so
// SVG attributes here read the fully-qualified custom property directly.
const CHART_ACCENT = 'var(--color-accent)';
const CHART_BORDER = 'var(--color-border)';
const CHART_MUTED = 'var(--color-muted-foreground)';
const CHART_SURFACE = 'var(--color-surface)';
const CHART_FOREGROUND = 'var(--color-foreground)';

/** Single ratio against a 100% limit — a meter, not a two-slice pie (the
 *  dataviz skill is explicit that a share/rate belongs on a track, not a
 *  donut). Matches the capacity bar on EventDetailPage: h-1.5, rounded-full,
 *  bg-border track, bg-accent fill. */
function Meter({ label, value, displayValue }: { label: string; value: number | null; displayValue: string }) {
  const pct = value === null ? 0 : Math.max(0, Math.min(100, value));
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-semibold text-muted-foreground">{label}</span>
        <span className="text-sm font-semibold text-foreground">{displayValue}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-border" aria-label={displayValue}>
        <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function CommunityOverviewTab({ scope }: { scope: CommunityScopeState }) {
  const { t, language } = useLanguage();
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
  const activeSharePct = data.total_members > 0
    ? Math.round((data.active_members / data.total_members) * 100)
    : null;
  const activeShareLabel = activeSharePct === null ? '—' : `${activeSharePct}%`;

  // The community's journey, low → high, one accent hue: everyone who belongs,
  // those who confirmed they'd show up, those the QR scanner actually saw.
  // A single series needs no legend — the section title already says what's
  // plotted (dataviz skill, marks-and-anatomy.md).
  const numberFormatter = new Intl.NumberFormat(language);
  const journeyData = [
    { key: 'members', label: t('cmTotalMembers'), value: data.total_members },
    { key: 'confirmed', label: t('cmConfirmedParticipants'), value: data.confirmed_participants },
    { key: 'attended', label: t('cmQrAttendances'), value: data.qr_attendances },
  ];
  const hasJourneyData = journeyData.some((row) => row.value > 0);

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
        title={t('cmVisualSummary')}
        icon={<BarChart3 size={16} className="text-accent shrink-0" />}
      >
        {!hasJourneyData ? (
          <p className="p-10 text-center text-sm font-semibold text-muted-foreground">
            {t('cmNoDataYet')}
          </p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-8 p-4 sm:p-6">
            <div className="lg:col-span-3">
              <p className="text-xs font-bold text-muted-foreground mb-3">
                {t('cmParticipationJourney')}
              </p>
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <BarChart
                    data={journeyData}
                    layout="vertical"
                    margin={{ top: 4, right: 40, bottom: 4, left: 4 }}
                    barCategoryGap="28%"
                  >
                    <CartesianGrid stroke={CHART_BORDER} horizontal={false} />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: CHART_MUTED }}
                      axisLine={{ stroke: CHART_BORDER }}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="label"
                      width={168}
                      tick={{ fontSize: 11, fill: CHART_MUTED }}
                      axisLine={{ stroke: CHART_BORDER }}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--color-surface-2)' }}
                      contentStyle={{ background: CHART_SURFACE, border: `1px solid ${CHART_BORDER}`, borderRadius: 4, fontSize: 12 }}
                      labelStyle={{ color: CHART_FOREGROUND, fontWeight: 600, marginBottom: 4 }}
                      itemStyle={{ color: CHART_MUTED }}
                      formatter={(value: number) => [numberFormatter.format(value), t('cmVisualSummary')]}
                    />
                    <Bar dataKey="value" fill={CHART_ACCENT} radius={[0, 4, 4, 0]} barSize={18}>
                      <LabelList
                        dataKey="value"
                        position="right"
                        formatter={(value: number) => numberFormatter.format(value)}
                        style={{ fill: CHART_FOREGROUND, fontSize: 12, fontWeight: 600 }}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-2 flex flex-col justify-center gap-6 lg:border-l lg:border-border lg:pl-8">
              <Meter label={t('cmAttendanceRate')} value={data.attendance_rate} displayValue={rate} />
              <Meter label={t('cmActiveShare')} value={activeSharePct} displayValue={activeShareLabel} />
            </div>
          </div>
        )}
      </SectionCard>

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
            {!data.contributions_tracked ? (
              <div className="text-xs font-bold text-muted-foreground/70 mt-2">
                {t('cmContributionsUnavailable')}
              </div>
            ) : (
              // The count above and the money below are different things; the
              // money stays split per currency so nothing is summed across them.
              <div className="text-xs font-bold text-muted-foreground/70 mt-2 flex flex-wrap gap-x-3">
                {(data.contribution_totals ?? []).length === 0
                  ? '—'
                  : data.contribution_totals.map((row) => (
                      <span key={row.currency}>
                        {formatMoney(row.total, row.currency, language)}
                      </span>
                    ))}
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
