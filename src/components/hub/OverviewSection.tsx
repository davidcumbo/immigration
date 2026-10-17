import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Calendar, Users, Star, Clock, AlertCircle, ChevronRight, Inbox, BadgeCheck, CheckCircle2, Circle,
} from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { openMessages } from '../../lib/desktopMessages';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { queryKeys } from '../../lib/queryKeys';
import { fetchHubOverview, hubQueryKeys, type HubSection } from '../../lib/professionalHub';
import { fetchMyServices, type MyServices } from '../../lib/serviceCatalog';
import { formatBookingWhen, viewerTimeZone } from '../../lib/bookingTime';
import type { HubBusinessProfile } from '../../pages/ProfessionalHub';
import {
  MetricCard, MetricSkeletons, SectionHeading, HubCard, EmptyState, RowSkeletons,
  StatusBadge, HubButton,
} from './HubPrimitives';
import { Avatar } from '../Avatar';

/** The three steps to a bookable page, read from the specialist's own services and schedule. */
function setupSteps(myServices: MyServices) {
  return {
    schedule: myServices.ready,
    service: myServices.services.length > 0,
    approved: myServices.services.some((service) => service.status === 'active'),
  };
}

export function OverviewSection({
  business,
  onNavigate,
}: {
  business: HubBusinessProfile;
  onNavigate: (section: HubSection) => void;
}) {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const navigate = useNavigate();
  const viewerId = user?.id ?? '';

  const overview = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: hubQueryKeys.overview(viewerId),
    queryFn: fetchHubOverview,
    enabled: !!viewerId,
  });
  // Read only for the setup checklist: it shows until the schedule is ready and a service is approved.
  const services = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.bookings.myServices(viewerId),
    queryFn: fetchMyServices,
    enabled: !!viewerId,
  });

  if (overview.isError) {
    return (
      <EmptyState
        icon={<AlertCircle size={16} />}
        title={t('hubLoadError')}
      />
    );
  }

  const data = overview.data;
  const upcoming = data?.upcomingAppointments ?? [];
  const pending = data?.pendingRequests ?? 0;
  const unverified = business.is_verified === false;
  const hasAttention = pending > 0 || unverified;
  const steps = services.data ? setupSteps(services.data) : null;
  const setupDone = steps !== null && steps.schedule && steps.approved;
  const locale = localeTag(language);
  const viewerTz = viewerTimeZone();

  return (
    <div className="space-y-6">
      {steps && !setupDone && (
        <section>
          <SectionHeading title={t('setupChecklistTitle')} />
          <HubCard className="divide-y divide-border">
            <SetupRow
              done={steps.schedule}
              label={t('setupStepSchedule')}
              action={{ label: t('setupStepScheduleAction'), onClick: () => onNavigate('availability') }}
            />
            <SetupRow
              done={steps.service}
              label={t('setupStepService')}
              action={{ label: t('setupStepServiceAction'), onClick: () => onNavigate('services') }}
            />
            <SetupRow done={steps.approved} label={t('setupStepApproved')} hint={t('setupStepApprovedDesc')} />
          </HubCard>
        </section>
      )}

      {/* Every card either filters a section or reports a number. None are decorative. */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {overview.isPending ? (
          <MetricSkeletons count={4} />
        ) : (
          <>
            <MetricCard
              icon={<Calendar size={14} />}
              label={t('hubTodayAppointments')}
              value={data?.todayAppointments ?? 0}
              onClick={() => onNavigate('schedule')}
            />
            <MetricCard
              icon={<Inbox size={14} />}
              label={t('hubNewLeads')}
              value={data?.newLeads ?? 0}
              onClick={() => onNavigate('clients')}
            />
            <MetricCard
              icon={<Users size={14} />}
              label={t('hubActiveClients')}
              value={data?.activeClients ?? 0}
              onClick={() => onNavigate('clients')}
            />
            <MetricCard
              icon={<Star size={14} />}
              label={t('hubRating')}
              value={data?.rating ?? '—'}
              hint={
                data?.reviewsCount
                  ? `${data.reviewsCount} ${t('hubReviews')}`
                  : t('hubNoReviewsYet')
              }
            />
          </>
        )}
      </div>

      {hasAttention && (
        <section>
          <SectionHeading title={t('hubNeedsAttention')} />
          <HubCard className="divide-y divide-border">
            {pending > 0 && (
              <div className="flex flex-wrap items-center gap-3 p-3">
                <AlertCircle size={16} className="text-accent shrink-0" />
                <p className="text-sm font-semibold text-foreground min-w-0 flex-1">
                  {pending}{' '}
                  {pending === 1 ? t('hubPendingRequestOne') : t('hubPendingRequestMany')}
                </p>
                <HubButton variant="primary" onClick={() => onNavigate('schedule')}>
                  {t('hubReview')}
                </HubButton>
              </div>
            )}
            {unverified && (
              <div className="flex flex-wrap items-center gap-3 p-3">
                <BadgeCheck size={16} className="text-muted-foreground shrink-0" />
                <p className="text-sm font-semibold text-foreground min-w-0 flex-1">
                  {t('verifyOverviewPrompt')}
                </p>
                <HubButton onClick={() => onNavigate('mypage')}>
                  {t('verifyOverviewAction')}
                </HubButton>
              </div>
            )}
          </HubCard>
        </section>
      )}

      <section>
        <SectionHeading
          title={t('hubUpcomingAppointments')}
          right={
            <HubButton onClick={() => onNavigate('schedule')}>
              {t('hubSeeAll')}
              <ChevronRight size={13} />
            </HubButton>
          }
        />
        <HubCard>
          {overview.isPending ? (
            <RowSkeletons count={3} />
          ) : upcoming.length === 0 ? (
            <div className="p-3">
              <EmptyState
                icon={<Calendar size={16} />}
                title={t('hubNoUpcoming')}
              />
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {upcoming.map((appt) => (
                <li key={appt.id} className="flex flex-wrap items-center gap-2 sm:gap-3 p-3">
                  <div className="w-8 h-8 rounded-full overflow-hidden border border-border shrink-0">
                    <Avatar src={appt.clientAvatar ?? ''} className="w-full h-full" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground break-words">
                      {appt.clientName || t('hubUnknownClient')}
                    </p>
                    <p className="text-xs font-bold text-muted-foreground break-words">
                      {appt.serviceTitle || t('hubNoService')} · {formatBookingWhen(appt, 'specialist', viewerTz, locale, t)}
                    </p>
                  </div>
                  <StatusBadge
                    tone={appt.status === 'approved' ? 'accent' : 'neutral'}
                    label={appt.status === 'approved' ? t('bookingStatusApproved') : t('bookingStatusPending')}
                  />
                  {appt.clientId && (
                    <HubButton
                      onClick={() =>
                        openMessages(
                          navigate,
                          `/messages?type=user&id=${appt.clientId}&businessId=${business.id}`,
                        )
                      }
                    >
                      {t('message')}
                    </HubButton>
                  )}
                </li>
              ))}
            </ul>
          )}
        </HubCard>
      </section>

      <section className="grid gap-3 md:grid-cols-2">
        <HubCard className="p-3 sm:p-4">
          <div className="flex items-center gap-2 mb-2 text-accent">
            <Clock size={14} />
            <span className="text-xs font-bold text-muted-foreground">
              {t('hubActivitySummary')}
            </span>
          </div>
          <dl className="space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-sm font-semibold text-muted-foreground">
                {t('hubNavServices')}
              </dt>
              <dd className="text-sm font-semibold text-foreground tabular-nums">
                {data?.servicesCount ?? 0}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-sm font-semibold text-muted-foreground">
                {t('hubReviews')}
              </dt>
              <dd className="text-sm font-semibold text-foreground tabular-nums">
                {data?.reviewsCount ?? 0}
              </dd>
            </div>
          </dl>
          <HubButton className="mt-3 w-full" onClick={() => onNavigate('analytics')}>
            {t('hubOpenAnalytics')}
          </HubButton>
        </HubCard>

        <HubCard className="p-3 sm:p-4">
          <div className="flex items-center gap-2 mb-2 text-accent">
            <Users size={14} />
            <span className="text-xs font-bold text-muted-foreground">
              {t('hubClientsSummary')}
            </span>
          </div>
          <p className="text-sm font-semibold text-muted-foreground">
            {t('hubClientsSummaryDesc')}
          </p>
          <HubButton variant="primary" className="mt-3 w-full" onClick={() => onNavigate('clients')}>
            {t('hubOpenClients')}
          </HubButton>
        </HubCard>
      </section>
    </div>
  );
}

function SetupRow({ done, label, hint, action }: {
  done: boolean;
  label: string;
  hint?: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 p-3">
      {done
        ? <CheckCircle2 size={16} className="text-accent shrink-0" aria-hidden="true" />
        : <Circle size={16} className="text-muted-foreground shrink-0" aria-hidden="true" />}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-foreground">{label}</p>
        {!done && hint && <p className="text-xs font-semibold text-muted-foreground">{hint}</p>}
      </div>
      {!done && action && <HubButton onClick={action.onClick}>{action.label}</HubButton>}
    </div>
  );
}

export default OverviewSection;
