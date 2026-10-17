import React from 'react';
import {
  Bar, BarChart, CartesianGrid, Cell, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { BarChart3, Info } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useCommunityOverview } from '../../hooks/queries/useCommunityManagement';
import type { CommunityScopeState } from './types';
import { SectionCard } from './CommunityShared';
import { formatMoney } from '../../lib/money';

// Chart tokens: the Tailwind v4 @theme block only compiles the `--color-*`
// namespace (bg-accent, text-accent, ...) — there is no bare `--accent`, so
// SVG attributes here read the fully-qualified custom property directly.
const CHART_BORDER = 'var(--color-border)';
const CHART_MUTED = 'var(--color-muted-foreground)';
const CHART_SURFACE = 'var(--color-surface)';
const CHART_FOREGROUND = 'var(--color-foreground)';
const CHART_COLORS = ['#1d9bf0', '#8b5cf6', '#22d3ee'] as const;

/** Compact percentage indicator with a neutral track and a flat brand color. */
function RateRing({
  label,
  value,
  displayValue,
  color,
}: {
  label: string;
  value: number | null;
  displayValue: string;
  color: string;
}) {
  const pct = value === null ? 0 : Math.max(0, Math.min(100, value));
  const circumference = 2 * Math.PI * 38;

  return (
    <div className="flex min-w-0 items-center gap-4 rounded-sm border border-border bg-surface-2/45 p-4">
      <div className="relative h-24 w-24 shrink-0" aria-label={`${label}: ${displayValue}`}>
        <svg viewBox="0 0 96 96" className="h-full w-full -rotate-90" aria-hidden="true">
          <circle cx="48" cy="48" r="38" fill="none" stroke={CHART_BORDER} strokeWidth="9" />
          <circle
            cx="48"
            cy="48"
            r="38"
            fill="none"
            stroke={color}
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - pct / 100)}
            className="transition-[stroke-dashoffset] duration-700 ease-out"
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-lg font-black text-foreground">
          {displayValue}
        </span>
      </div>
      <div className="min-w-0">
        <span className="mb-2 block h-1 w-8 rounded-full" style={{ backgroundColor: color }} />
        <p className="text-sm font-bold leading-snug text-foreground">{label}</p>
        <p className="mt-1 text-xs font-semibold text-muted-foreground">0–100%</p>
      </div>
    </div>
  );
}

export function CommunityOverviewTab({ scope }: { scope: CommunityScopeState }) {
  const { t, language } = useLanguage();
  const { data, isLoading, error } = useCommunityOverview(scope.countryId, scope.city);

  if (isLoading) {
    return (
      <SectionCard
        title={t('cmVisualSummary')}
        icon={<BarChart3 size={16} className="text-accent shrink-0" />}
      >
        <div className="h-64 animate-pulse bg-surface-2/40" />
        <div className="grid grid-cols-2 gap-px border-t border-border bg-border lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="bg-surface p-5 sm:p-6">
              <div className="mb-3 h-8 w-12 animate-pulse rounded-sm bg-surface-2" />
              <div className="h-4 w-24 animate-pulse rounded-sm bg-surface-2" />
            </div>
          ))}
        </div>
      </SectionCard>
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
  const summaryStats = [
    { label: t('cmTotalMembers'), value: data.total_members },
    { label: t('cmActiveMembers'), value: data.active_members },
    { label: t('cmNewThisMonth'), value: data.new_members_this_month },
    { label: t('cmCitiesCount'), value: data.cities },
    { label: t('cmUpcomingEvents'), value: data.upcoming_events },
    { label: t('cmPastEvents'), value: data.past_events },
    { label: t('cmCommunityLeaders'), value: data.community_leaders },
    { label: t('cmOrganizersCount'), value: data.organizers },
  ];

  // The community journey: everyone who belongs, those who confirmed, and
  // those whose attendance was recorded by the QR scanner.
  const numberFormatter = new Intl.NumberFormat(language);
  const journeyData = [
    { key: 'members', label: t('cmTotalMembers'), value: data.total_members, color: CHART_COLORS[0] },
    { key: 'confirmed', label: t('cmConfirmedParticipants'), value: data.confirmed_participants, color: CHART_COLORS[1] },
    { key: 'attended', label: t('cmQrAttendances'), value: data.qr_attendances, color: CHART_COLORS[2] },
  ];
  const hasJourneyData = journeyData.some((row) => row.value > 0);

  return (
    <div className="space-y-8">
      <SectionCard
        title={t('cmVisualSummary')}
        icon={<BarChart3 size={16} className="text-accent shrink-0" />}
      >
        {!hasJourneyData ? (
          <p className="p-10 text-center text-sm font-semibold text-muted-foreground">
            {t('cmNoDataYet')}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-6 p-4 sm:p-6 lg:grid-cols-5 lg:gap-8">
            <div className="min-w-0 lg:col-span-3">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-black uppercase tracking-[0.12em] text-foreground">
                  {t('cmParticipationJourney')}
                </p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  {journeyData.map((item) => (
                    <span key={item.key} className="flex items-center gap-1.5 text-[11px] font-bold text-muted-foreground">
                      <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: item.color }} />
                      {item.label}
                    </span>
                  ))}
                </div>
              </div>
              <div className="h-64 rounded-sm border border-border bg-surface-2/25 px-2 pb-2 pt-5 sm:px-4">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <BarChart
                    data={journeyData}
                    margin={{ top: 18, right: 10, bottom: 6, left: -12 }}
                    barCategoryGap="38%"
                  >
                    <CartesianGrid stroke={CHART_BORDER} vertical={false} strokeDasharray="4 6" />
                    <XAxis
                      type="category"
                      dataKey="label"
                      interval={0}
                      tick={{ fontSize: 10, fill: CHART_MUTED, fontWeight: 600 }}
                      axisLine={{ stroke: CHART_BORDER }}
                      tickLine={false}
                    />
                    <YAxis
                      type="number"
                      allowDecimals={false}
                      width={40}
                      tick={{ fontSize: 10, fill: CHART_MUTED }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'var(--color-surface-2)' }}
                      contentStyle={{ background: CHART_SURFACE, border: `1px solid ${CHART_BORDER}`, borderRadius: 4, fontSize: 12 }}
                      labelStyle={{ color: CHART_FOREGROUND, fontWeight: 600, marginBottom: 4 }}
                      itemStyle={{ color: CHART_MUTED }}
                      formatter={(value: number) => [numberFormatter.format(value), t('cmVisualSummary')]}
                    />
                    <Bar dataKey="value" radius={[7, 7, 0, 0]} maxBarSize={58} animationDuration={700}>
                      {journeyData.map((item) => <Cell key={item.key} fill={item.color} />)}
                      <LabelList
                        dataKey="value"
                        position="top"
                        formatter={(value: number) => numberFormatter.format(value)}
                        style={{ fill: CHART_FOREGROUND, fontSize: 12, fontWeight: 800 }}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="flex flex-col justify-center gap-3 lg:col-span-2 lg:border-l lg:border-border lg:pl-8">
              <RateRing
                label={t('cmAttendanceRate')}
                value={data.attendance_rate}
                displayValue={rate}
                color={CHART_COLORS[2]}
              />
              <RateRing
                label={t('cmActiveShare')}
                value={activeSharePct}
                displayValue={activeShareLabel}
                color={CHART_COLORS[1]}
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-px border-t border-border bg-border lg:grid-cols-4">
          {summaryStats.map((stat) => (
            <div key={stat.label} className="min-w-0 bg-surface p-5 sm:p-6">
              <div className="mb-1 text-3xl font-semibold leading-none text-foreground">
                {numberFormatter.format(stat.value)}
              </div>
              <div className="text-sm font-semibold leading-snug text-muted-foreground">
                {stat.label}
              </div>
            </div>
          ))}
        </div>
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
