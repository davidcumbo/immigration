import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, BadgeCheck, Calendar, CheckCircle2, ChevronRight, Circle, Sparkles } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { openMessages } from '../../lib/desktopMessages';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { queryKeys } from '../../lib/queryKeys';
import { HUB_SECTIONS, fetchHubOverview, hubQueryKeys, type HubSection } from '../../lib/professionalHub';
import { fetchMyServices, type MyServices } from '../../lib/serviceCatalog';
import { formatBookingWhen, viewerTimeZone } from '../../lib/bookingTime';
import type { HubBusinessProfile } from '../../pages/ProfessionalHub';
import { HUB_SECTION_META } from './hubSections';
import { StatusBadge } from './HubPrimitives';
import { Avatar } from '../Avatar';
import { VerifiedBadge } from '../VerifiedBadge';
import '../ui/listRows.css';

/** The three steps to a bookable page, read from the specialist's own services and schedule. */
function setupSteps(myServices: MyServices) {
  return {
    schedule: myServices.ready,
    service: myServices.services.length > 0,
    approved: myServices.services.some((service) => service.status === 'active'),
  };
}

/**
 * The specialist's panel (the owner, 2026-10-24: "organize o painel … assim como do Instagram"): one
 * column of lists — who you are, what needs you, the numbers, every tool, the next sessions. Each
 * row opens its section; nothing on it is decoration.
 */
export function OverviewSection({ business, displayName, publicHref, onNavigate }: {
  business: HubBusinessProfile;
  displayName: string;
  publicHref: string;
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

  const data = overview.isError ? undefined : overview.data;
  const upcoming = data?.upcomingAppointments ?? [];
  const pending = data?.pendingRequests ?? 0;
  const panfiloOpen = data?.panfiloOpen ?? 0;
  const unverified = business.is_verified === false;
  const steps = services.data ? setupSteps(services.data) : null;
  const setupDone = steps !== null && steps.schedule && steps.approved;
  const locale = localeTag(language);
  const viewerTz = viewerTimeZone();
  const value = (n: number | null | undefined) => (overview.isPending ? '…' : n ?? '—');
  const rating = data?.rating === null || data?.rating === undefined
    ? '—'
    : new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(data.rating);

  return (
    <div className="hub-panel">
      <section className="ui-card">
        <button type="button" className="ui-list-row hub-identity" onClick={() => navigate(publicHref)}>
          <span className="hub-identity-avatar"><Avatar src={business.logo_url ?? ''} className="w-full h-full" /></span>
          <span className="ui-list-main">
            <span className="ui-list-title hub-identity-name">
              {displayName}
              {business.is_verified && <VerifiedBadge size={15} />}
            </span>
            <span className="ui-list-desc">{t('hubViewPublicPage') || 'Ver página pública'}</span>
          </span>
          <ChevronRight className="ui-list-chevron" aria-hidden="true" />
        </button>
      </section>

      {steps && !setupDone && (
        <section>
          <h2 className="ui-list-heading">{t('setupChecklistTitle')}</h2>
          <div className="ui-card">
            <SetupRow done={steps.schedule} label={t('setupStepSchedule')}
              action={{ label: t('setupStepScheduleAction'), onClick: () => onNavigate('availability') }} />
            <SetupRow done={steps.service} label={t('setupStepService')}
              action={{ label: t('setupStepServiceAction'), onClick: () => onNavigate('services') }} />
            <SetupRow done={steps.approved} label={t('setupStepApproved')} hint={t('setupStepApprovedDesc')} />
          </div>
        </section>
      )}

      {(pending > 0 || panfiloOpen > 0 || unverified) && (
        <section className="ui-card">
          {pending > 0 && (
            <button type="button" className="ui-list-row" onClick={() => onNavigate('schedule')}>
              <AlertCircle className="ui-list-icon ui-list-icon--accent" aria-hidden="true" />
              <span className="ui-list-main ui-list-title">{pending} {pending === 1 ? t('hubPendingRequestOne') : t('hubPendingRequestMany')}</span>
              <span className="ui-list-badge">{t('hubReview')}</span>
              <ChevronRight className="ui-list-chevron" aria-hidden="true" />
            </button>
          )}
          {panfiloOpen > 0 && (
            <button type="button" className="ui-list-row" onClick={() => onNavigate('panfilo')}>
              <Sparkles className="ui-list-icon ui-list-icon--accent" aria-hidden="true" />
              <span className="ui-list-main ui-list-title">{panfiloOpen} {panfiloOpen === 1 ? t('panfiloInboxPendingOne') : t('panfiloInboxPendingMany')}</span>
              <span className="ui-list-badge">{t('hubReview')}</span>
              <ChevronRight className="ui-list-chevron" aria-hidden="true" />
            </button>
          )}
          {unverified && (
            <button type="button" className="ui-list-row" onClick={() => onNavigate('mypage')}>
              <BadgeCheck className="ui-list-icon" aria-hidden="true" />
              <span className="ui-list-main ui-list-title">{t('verifyOverviewPrompt')}</span>
              <ChevronRight className="ui-list-chevron" aria-hidden="true" />
            </button>
          )}
        </section>
      )}

      <section>
        <div className="ui-list-heading-row">
          <h2 className="ui-list-heading">{t('hubStatistics') || 'Estatísticas'}</h2>
        </div>
        <div className="ui-card">
          {overview.isError ? (
            <p role="alert" className="ui-list-row text-error text-sm font-semibold">{t('hubLoadError')}</p>
          ) : (
            <>
              <StatRow label={t('hubTodayAppointments')} value={value(data?.todayAppointments)} onClick={() => onNavigate('schedule')} />
              <StatRow label={t('hubNewLeads')} value={value(data?.newLeads)} onClick={() => onNavigate('clients')} />
              <StatRow label={t('hubActiveClients')} value={value(data?.activeClients)} onClick={() => onNavigate('clients')} />
              <StatRow label={t('hubRating')} value={overview.isPending ? '…' : `${rating} (${data?.reviewsCount ?? 0})`} onClick={() => onNavigate('analytics')} />
            </>
          )}
        </div>
      </section>

      <section>
        <h2 className="ui-list-heading">{t('hubYourTools') || 'As tuas ferramentas'}</h2>
        <nav className="ui-card" aria-label={t('hubNavLabel') || 'Secções do Hub Profissional'}>
          {HUB_SECTIONS.filter((id) => id !== 'overview').map((id) => {
            const meta = HUB_SECTION_META[id];
            const Icon = meta.icon;
            // What waits in a section, on its row: booking requests on the Agenda, Panfilo.ai requests on Panfilo.ai.
            const waiting = id === 'schedule' ? pending : id === 'panfilo' ? panfiloOpen : 0;
            return (
              <button key={id} type="button" className="ui-list-row" onClick={() => onNavigate(id)}>
                <Icon className="ui-list-icon" aria-hidden />
                <span className="ui-list-main ui-list-title">{t(meta.labelKey) || meta.fallback}</span>
                {waiting > 0 && <span className="ui-list-badge">{waiting}</span>}
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </button>
            );
          })}
        </nav>
      </section>

      <section>
        <div className="ui-list-heading-row">
          <h2 className="ui-list-heading">{t('hubUpcomingAppointments')}</h2>
          <button type="button" className="ui-list-link" onClick={() => onNavigate('schedule')}>{t('hubSeeAll')}</button>
        </div>
        <div className="ui-card">
          {overview.isPending ? (
            <p className="ui-list-row ui-list-desc">{t('loading')}</p>
          ) : upcoming.length === 0 ? (
            <div className="ui-list-row">
              <Calendar className="ui-list-icon" aria-hidden="true" />
              <span className="ui-list-main ui-list-desc">{t('hubNoUpcoming')}</span>
            </div>
          ) : (
            upcoming.map((appt) => (
              <button
                key={appt.id}
                type="button"
                className="ui-list-row"
                aria-label={`${appt.clientName || t('hubUnknownClient')} — ${t('message')}`}
                onClick={() => (appt.clientId
                  ? openMessages(navigate, `/messages?type=user&id=${appt.clientId}`)
                  : onNavigate('schedule'))}
              >
                <span className="hub-appt-avatar"><Avatar src={appt.clientAvatar ?? ''} className="w-full h-full" /></span>
                <span className="ui-list-main">
                  <span className="hub-appt-head">
                    <span className="ui-list-title">{appt.clientName || t('hubUnknownClient')}</span>
                    <StatusBadge
                      tone={appt.status === 'approved' ? 'accent' : 'neutral'}
                      label={appt.status === 'approved' ? t('bookingStatusApproved') : t('bookingStatusPending')}
                    />
                  </span>
                  <span className="ui-list-desc">{appt.serviceTitle || t('hubNoService')}</span>
                  <span className="ui-list-desc">{formatBookingWhen(appt, 'specialist', viewerTz, locale, t)}</span>
                </span>
                <ChevronRight className="ui-list-chevron" aria-hidden="true" />
              </button>
            ))
          )}
        </div>
      </section>
    </div>
  );
}

function StatRow({ label, value, onClick }: { label: string; value: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="ui-list-row" onClick={onClick}>
      <span className="ui-list-main ui-list-title">{label}</span>
      <span className="ui-list-value">{value}</span>
      <ChevronRight className="ui-list-chevron" aria-hidden="true" />
    </button>
  );
}

function SetupRow({ done, label, hint, action }: {
  done: boolean;
  label: string;
  hint?: string;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="ui-list-row">
      {done
        ? <CheckCircle2 className="ui-list-icon ui-list-icon--accent" aria-hidden="true" />
        : <Circle className="ui-list-icon" aria-hidden="true" />}
      <span className="ui-list-main">
        <span className="ui-list-title">{label}</span>
        {!done && hint && <span className="ui-list-desc">{hint}</span>}
      </span>
      {!done && action && <button type="button" className="ui-pill ui-pill--keep-label" onClick={action.onClick}>{action.label}</button>}
    </div>
  );
}

export default OverviewSection;
