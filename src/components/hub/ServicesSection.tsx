import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Package, Plus, Video } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { fillCopy, formatBookingWhen, viewerTimeZone } from '../../lib/bookingTime';
import { invalidateScheduling } from '../../lib/bookings';
import { localeTag } from '../../lib/i18n/language';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { rpcRefusal } from '../../lib/rpcFallback';
import { fetchHubAnalytics, hubQueryKeys, useHubBusinessProfile } from '../../lib/professionalHub';
import {
  CONFIRMATION_LABEL_KEYS, fetchMyServices, removeService, saveService, serviceErrorMessageKey, serviceStatusKey,
  type MyServices, type ServiceOwner,
} from '../../lib/serviceCatalog';
import {
  SERVICE_CREATE_MIN_COMPANIONS,
  hasCompanionsForServiceCreate,
} from '../../lib/specialistCompanions';
import { useAccompanyRelationship } from '../../hooks/useAccompanyRelationship';
import { serviceFacts } from '../booking/ServiceCard';
import { CompanionsGate } from '../CompanionsGate';
import { Avatar } from '../Avatar';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { DashCard, DashCluster, DashFigure, DashGrid, DashPage } from '../../dashboard/DashKit';
import { OfferFailure } from './OfferKit';
import { ServiceEditor } from './ServiceEditor';
import '../../dashboard/hub-agenda.css';

/** The colour of a service's status chip: green while it takes bookings, orange while it waits for review, red once refused. */
function statusChip(service: ServiceOwner): string {
  if (service.status === 'rejected') return 'dash-chip dash-chip--bad';
  if (service.status === 'pending') return 'dash-chip dash-chip--accent';
  return service.paused ? 'dash-chip' : 'dash-chip dash-chip--good';
}

/**
 * One service of the catalogue: its facts, its review state, what is booked on it and the actions
 * the owner has (edit, or resubmit once refused; pause or resume; remove). The facts line is the one
 * every list of services shows (serviceFacts), so a price reads the same here as on the public page.
 */
function ServiceRow({ service, videoOpen, busy, onEdit, onResubmit, onTogglePause, onRemove }: {
  service: ServiceOwner;
  /** Whether the face-to-face mode is offered right now: only then does its badge show. */
  videoOpen: boolean;
  busy: boolean;
  onEdit?: () => void;
  onResubmit?: () => void;
  onTogglePause: () => void;
  onRemove: () => void;
}) {
  const { t, language } = useLanguage();
  const upcoming = fillCopy(
    t(service.upcomingCount === 1 ? 'bookingUpcomingCountOne' : 'bookingUpcomingCountMany'),
    { count: String(service.upcomingCount) },
  );
  return (
    <li className="dash-row dash-row--wrap hubd-offer-service">
      <span className="dash-row-main">
        <span className="dash-row-title dash-row-title--wrap">{service.title}</span>
        <span className="dash-row-desc">{serviceFacts(service, t, localeTag(language))}</span>
        <span className="hubd-offer-chips">
          <span className={statusChip(service)}>{t(serviceStatusKey(service))}</span>
          <span className="dash-chip">{t(CONFIRMATION_LABEL_KEYS[service.confirmation])}</span>
          {videoOpen && service.videoMode !== 'off' && (
            <span className="dash-chip dash-chip--accent">
              <Video size={12} aria-hidden="true" />
              {t(service.videoMode === 'only' ? 'serviceFaceOnly' : 'serviceFaceOptional')}
            </span>
          )}
        </span>
        <span className="dash-row-desc">{upcoming}</span>
        {service.status === 'rejected' && service.adminMessage && (
          <span className="hubd-offer-reason text-error">{service.adminMessage}</span>
        )}
      </span>
      <span className="dash-row-actions">
        {onEdit && <button type="button" className="dash-btn" disabled={busy} onClick={onEdit}>{t('serviceEdit')}</button>}
        {onResubmit && <button type="button" className="dash-btn dash-btn--ink" disabled={busy} onClick={onResubmit}>{t('serviceResubmit')}</button>}
        <button type="button" className="dash-btn" disabled={busy} onClick={onTogglePause}>{t(service.paused ? 'serviceResume' : 'servicePause')}</button>
        <button type="button" className="dash-btn" disabled={busy} onClick={onRemove}>{t('serviceRemove')}</button>
      </span>
    </li>
  );
}

/**
 * The specialist's catalogue in the Hub: how many services take bookings and how many bookings are
 * ahead, then each service as a row, which carries the review state, the upcoming bookings and the
 * actions (edit or resubmit, pause or resume, remove). Every write goes through the scheduling RPCs
 * and invalidates the scheduling caches, so the Agenda and the public page agree with what was just saved.
 */
export function ServicesSection() {
  const { t, language } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const viewerId = user?.id ?? '';
  const [editor, setEditor] = useState<{ service: ServiceOwner | null } | null>(null);
  const [removing, setRemoving] = useState<ServiceOwner | null>(null);
  const accompanyRel = useAccompanyRelationship(viewerId || null, 'hub-services', { includeCounts: Boolean(viewerId) });
  const hubProfile = useHubBusinessProfile();
  const badgeReady = hubProfile.data?.is_verified === true;
  const canCreateService = hasCompanionsForServiceCreate(accompanyRel.companionCount) && badgeReady;
  const locale = localeTag(language);

  // Conteúdo → "Criar serviço" lands with ?create=1; open the editor once, then clear the flag.
  // Wait until companion counts resolve so a still-loading gate does not drop the intent.
  useEffect(() => {
    if (searchParams.get('create') !== '1') return;
    if (accompanyRel.companionCount === null || hubProfile.isLoading) return;
    const params = new URLSearchParams(searchParams);
    params.delete('create');
    setSearchParams(params, { replace: true });
    if (canCreateService) setEditor({ service: null });
  }, [searchParams, setSearchParams, canCreateService, accompanyRel.companionCount, hubProfile.isLoading]);

  const { data, isError, refetch } = useQuery<MyServices>({
    queryKey: queryKeys.bookings.myServices(viewerId),
    queryFn: fetchMyServices,
    enabled: viewerId !== '',
    ...sensitiveQueryOptions(),
  });

  const analytics = useQuery({
    queryKey: hubQueryKeys.analytics(viewerId),
    queryFn: fetchHubAnalytics,
    enabled: viewerId !== '',
    ...sensitiveQueryOptions(),
  });
  const weekAppointments = analytics.data?.appointments_this_week ?? [];

  const pause = useMutation({
    mutationFn: (service: ServiceOwner) => saveService(service.id, { paused: !service.paused }),
    onSuccess: (saved) => {
      void invalidateScheduling(queryClient, viewerId);
      addToast(t(saved.paused ? 'servicePausedToast' : 'serviceResumedToast'), 'success');
    },
    onError: (error) => addToast(t(serviceErrorMessageKey(error).key), 'error'),
  });

  const remove = useMutation({
    mutationFn: (service: ServiceOwner) => removeService(service.id),
    onSuccess: (result) => {
      void invalidateScheduling(queryClient, viewerId);
      setRemoving(null);
      addToast(t(result === 'archived' ? 'serviceArchivedToast' : 'serviceRemovedToast'), 'success');
    },
    onError: (error) => {
      // The refusal names how many upcoming bookings still hold the service: the count goes into the message.
      const count = rpcRefusal(error)?.details ?? '';
      setRemoving(null);
      addToast(t(serviceErrorMessageKey(error).key).replace('{count}', count), 'error');
    },
  });

  if (isError) return <OfferFailure onRetry={() => { void refetch(); }} />;

  const create = () => {
    if (!canCreateService) return;
    setEditor({ service: null });
  };
  const edit = (service: ServiceOwner) => setEditor({ service });
  const services = data?.services ?? [];
  const skeleton = <div className="dash-skeleton" style={{ height: 28 }} />;
  let order = 0;
  const next = () => order++;

  return (
    <DashPage testId="hub-services" className="hubd-offer-page">
      <DashGrid>
        {data && !data.ready && (
          <DashCard span={12} index={next()} tone="accent" title={t('servicesSetupTitle')}>
            <p className="dash-card-desc dash-muted-text">{t('servicesSetupDesc')}</p>
            <div className="dash-actions">
              <Link to="/dashboard?section=availability" className="dash-btn dash-btn--ink">{t('servicesSetupAction')}</Link>
            </div>
          </DashCard>
        )}

        {!hasCompanionsForServiceCreate(accompanyRel.companionCount) && viewerId && (
          <DashCard span={12} index={next()} title={t('serviceCompanionsGateTitle') || 'Ainda não podes criar serviços'}>
            <CompanionsGate
              kind="services"
              companions={accompanyRel.companionCount}
              min={SERVICE_CREATE_MIN_COMPANIONS}
              userId={viewerId}
            />
          </DashCard>
        )}

        {hasCompanionsForServiceCreate(accompanyRel.companionCount) && !badgeReady && !hubProfile.isLoading && (
          <DashCard span={12} index={next()} title={t('serviceErrorBadgeRequired')}>
            <p className="dash-card-desc dash-muted-text">{t('verifyOverviewPrompt')}</p>
          </DashCard>
        )}

        <DashCluster span={12}>
          <DashCard index={next()} lift title={t('hubServicesActiveTitle')}>
            {data ? <DashFigure value={services.filter((service) => service.status === 'active' && !service.paused).length} small /> : skeleton}
          </DashCard>
          <DashCard index={next()} lift title={t('hubUpcomingAppointments')}>
            {data ? <DashFigure value={services.reduce((sum, service) => sum + service.upcomingCount, 0)} small /> : skeleton}
          </DashCard>
          <DashCard index={next()} lift title={t('hubCreatorWeekAppointments')}>
            {analytics.isPending
              ? skeleton
              : <DashFigure value={weekAppointments.length} small />}
          </DashCard>
        </DashCluster>

        <DashCard
          span={12}
          index={next()}
          title={t('hubCreatorWeekAppointments')}
          description={fillCopy(t('hubCreatorAppointmentsThisWeek'), { count: String(weekAppointments.length) })}
        >
          {analytics.isPending ? (
            <div className="dash-skeleton" style={{ height: 96 }} />
          ) : weekAppointments.length === 0 ? (
            <p className="dash-empty">{t('hubCreatorServicesWeekEmpty')}</p>
          ) : (
            <ul className="dash-rows">
              {weekAppointments.map((row) => (
                <li key={row.id} className="dash-row dash-row--wrap">
                  <Avatar src={row.client_avatar ?? ''} className="dash-photo" />
                  <span className="dash-row-main">
                    <span className="dash-row-title dash-row-title--wrap">{row.client_name || t('hubUnknownClient')}</span>
                    <span className="dash-row-desc">
                      {formatBookingWhen(
                        {
                          startsAt: row.starts_at,
                          endsAt: row.ends_at,
                          timeZone: row.time_zone || 'UTC',
                          zoneAssumed: Boolean(row.zone_assumed),
                        },
                        'specialist',
                        viewerTimeZone(),
                        locale,
                        t,
                      )}
                    </span>
                    <span className="dash-row-desc">{row.service_title || t('hubNavSchedule')}</span>
                  </span>
                  <span className="dash-row-actions">
                    <Link to="/dashboard?section=schedule" className="dash-btn">{t('hubNavSchedule')}</Link>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </DashCard>

        <DashCard span={12} index={next()} className="hubd-offer-head" title={t('hubNavServices')} description={t('serviceListDesc')}
          action={(
            <button type="button" className="dash-btn dash-btn--ink" onClick={create} disabled={!data || !canCreateService}>
              <Plus size={14} aria-hidden="true" />
              {t('serviceCreate')}
            </button>
          )}>
          {!data ? (
            <div className="dash-skeleton" style={{ height: 150 }} />
          ) : services.length === 0 ? (
            <div className="hubd-offer-empty">
              <Package className="h-5 w-5" aria-hidden="true" />
              <p className="dash-empty">{t('servicesEmpty')}</p>
            </div>
          ) : (
            <ul className="dash-rows">
              {services.map((service) => {
                const rejected = service.status === 'rejected';
                return (
                  <ServiceRow
                    key={service.id}
                    service={service}
                    videoOpen={data.videoAvailable}
                    busy={pause.isPending || remove.isPending}
                    onEdit={rejected ? undefined : () => edit(service)}
                    onResubmit={rejected ? () => edit(service) : undefined}
                    onTogglePause={() => pause.mutate(service)}
                    onRemove={() => setRemoving(service)}
                  />
                );
              })}
            </ul>
          )}
        </DashCard>
      </DashGrid>

      {editor && data && (
        <ServiceEditor service={editor.service} myServices={data} onClose={() => setEditor(null)} />
      )}

      <ConfirmDialog
        open={removing !== null}
        title={t('serviceRemoveTitle')}
        message={t('serviceRemoveMessage')}
        confirmLabel={t('serviceRemoveConfirm')}
        destructive
        busy={remove.isPending}
        onConfirm={() => {
          if (removing) remove.mutate(removing);
        }}
        onCancel={() => setRemoving(null)}
      />
    </DashPage>
  );
}

export default ServicesSection;
