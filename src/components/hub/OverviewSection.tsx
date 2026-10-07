import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Calendar, Users, Star, Clock, AlertCircle, ChevronRight, Inbox, BadgeCheck,
} from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { openMessages } from '../../lib/desktopMessages';
import { QUERY_TIMING } from '../../lib/queryPolicy';
import {
  fetchHubOverview, hubQueryKeys, formatBookingSlot, type HubSection,
} from '../../lib/professionalHub';
import type { HubBusinessProfile } from '../../pages/ProfessionalHub';
import {
  MetricCard, MetricSkeletons, SectionHeading, HubCard, EmptyState, RowSkeletons,
  StatusBadge, HubButton,
} from './HubPrimitives';
import { Avatar } from '../Avatar';

export function OverviewSection({
  business,
  onNavigate,
}: {
  business: HubBusinessProfile;
  onNavigate: (section: HubSection) => void;
}) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const navigate = useNavigate();

  const { data, isLoading, isError } = useQuery({
    queryKey: hubQueryKeys.overview(user?.id ?? ''),
    queryFn: fetchHubOverview,
    enabled: !!user?.id,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });

  if (isError) {
    return (
      <EmptyState
        icon={<AlertCircle size={16} />}
        title={t('hubLoadError') || 'Não foi possível carregar os dados. Tente novamente.'}
      />
    );
  }

  const pending = data?.pending_requests ?? 0;
  const unverified = business.is_verified === false;
  const hasAttention = pending > 0 || unverified;

  return (
    <div className="space-y-6">
      {/* Every card either filters a section or reports a number. None are decorative. */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {isLoading ? (
          <MetricSkeletons count={4} />
        ) : (
          <>
            <MetricCard
              icon={<Calendar size={14} />}
              label={t('hubTodayAppointments') || 'Marcações hoje'}
              value={data?.today_appointments ?? 0}
              onClick={() => onNavigate('schedule')}
            />
            <MetricCard
              icon={<Inbox size={14} />}
              label={t('hubNewLeads') || 'Novos pedidos'}
              value={data?.new_leads ?? 0}
              onClick={() => onNavigate('clients')}
            />
            <MetricCard
              icon={<Users size={14} />}
              label={t('hubActiveClients') || 'Clientes ativos'}
              value={data?.active_clients ?? 0}
              onClick={() => onNavigate('clients')}
            />
            <MetricCard
              icon={<Star size={14} />}
              label={t('hubRating') || 'Avaliação'}
              value={data?.rating ?? '—'}
              hint={
                data?.reviews_count
                  ? `${data.reviews_count} ${t('hubReviews') || 'avaliações'}`
                  : t('hubNoReviewsYet') || 'Ainda sem avaliações'
              }
            />
          </>
        )}
      </div>

      {hasAttention && (
        <section>
          <SectionHeading title={t('hubNeedsAttention') || 'Precisa de atenção'} />
          <HubCard className="divide-y divide-border">
            {pending > 0 && (
              <div className="flex flex-wrap items-center gap-3 p-3">
                <AlertCircle size={16} className="text-accent shrink-0" />
                <p className="text-sm font-semibold text-foreground min-w-0 flex-1">
                  {pending}{' '}
                  {pending === 1
                    ? t('hubPendingRequestOne') || 'pedido de marcação à espera de resposta'
                    : t('hubPendingRequestMany') || 'pedidos de marcação à espera de resposta'}
                </p>
                <HubButton variant="primary" onClick={() => onNavigate('schedule')}>
                  {t('hubReview') || 'Rever'}
                </HubButton>
              </div>
            )}
            {unverified && (
              <div className="flex flex-wrap items-center gap-3 p-3">
                <BadgeCheck size={16} className="text-muted-foreground shrink-0" />
                <p className="text-sm font-semibold text-foreground min-w-0 flex-1">
                  {t('verifyOverviewPrompt') || 'A sua página não está verificada. Peça a verificação para mostrar o selo.'}
                </p>
                <HubButton onClick={() => onNavigate('mypage')}>
                  {t('verifyOverviewAction') || 'Ver verificação'}
                </HubButton>
              </div>
            )}
          </HubCard>
        </section>
      )}

      <section>
        <SectionHeading
          title={t('hubUpcomingAppointments') || 'Próximas marcações'}
          right={
            <HubButton onClick={() => onNavigate('schedule')}>
              {t('hubSeeAll') || 'Ver tudo'}
              <ChevronRight size={13} />
            </HubButton>
          }
        />
        <HubCard>
          {isLoading ? (
            <RowSkeletons count={3} />
          ) : (data?.upcoming_appointments?.length ?? 0) === 0 ? (
            <div className="p-3">
              <EmptyState
                icon={<Calendar size={16} />}
                title={t('hubNoUpcoming') || 'Sem marcações agendadas.'}
              />
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {data!.upcoming_appointments.map((appt) => (
                <li key={appt.id} className="flex flex-wrap items-center gap-2 sm:gap-3 p-3">
                  <div className="w-8 h-8 rounded-full overflow-hidden border border-border shrink-0">
                    <Avatar src={appt.client_avatar ?? ''} className="w-full h-full" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground break-words">
                      {appt.client_name || t('hubUnknownClient') || 'Cliente'}
                    </p>
                    <p className="text-xs font-bold text-muted-foreground break-words">
                      {appt.service_title || t('hubNoService') || 'Sem serviço'} ·{' '}
                      {formatBookingSlot(appt.booking_date, appt.booking_time)}
                    </p>
                  </div>
                  <StatusBadge
                    tone={appt.status === 'approved' ? 'accent' : 'neutral'}
                    label={
                      appt.status === 'approved'
                        ? t('confirmed') || 'Confirmada'
                        : t('pending') || 'Pendente'
                    }
                  />
                  {appt.client_id && (
                    <HubButton
                      onClick={() =>
                        openMessages(
                          navigate,
                          `/messages?type=user&id=${appt.client_id}&businessId=${business.id}`,
                        )
                      }
                    >
                      {t('message') || 'Mensagem'}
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
              {t('hubActivitySummary') || 'Resumo de atividade'}
            </span>
          </div>
          <dl className="space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-sm font-semibold text-muted-foreground">
                {t('hubNavServices') || 'Serviços'}
              </dt>
              <dd className="text-sm font-semibold text-foreground tabular-nums">
                {data?.services_count ?? 0}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-sm font-semibold text-muted-foreground">
                {t('hubReviews') || 'Avaliações'}
              </dt>
              <dd className="text-sm font-semibold text-foreground tabular-nums">
                {data?.reviews_count ?? 0}
              </dd>
            </div>
          </dl>
          <HubButton className="mt-3 w-full" onClick={() => onNavigate('analytics')}>
            {t('hubOpenAnalytics') || 'Abrir análises'}
          </HubButton>
        </HubCard>

        <HubCard className="p-3 sm:p-4">
          <div className="flex items-center gap-2 mb-2 text-accent">
            <Users size={14} />
            <span className="text-xs font-bold text-muted-foreground">
              {t('hubClientsSummary') || 'Clientes'}
            </span>
          </div>
          <p className="text-sm font-semibold text-muted-foreground">
            {t('hubClientsSummaryDesc') ||
              'Acompanhe cada cliente desde o primeiro pedido até à conclusão do processo.'}
          </p>
          <HubButton variant="primary" className="mt-3 w-full" onClick={() => onNavigate('clients')}>
            {t('hubOpenClients') || 'Abrir clientes'}
          </HubButton>
        </HubCard>
      </section>
    </div>
  );
}

export default OverviewSection;
