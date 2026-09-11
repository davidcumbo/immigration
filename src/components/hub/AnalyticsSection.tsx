import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle, BarChart2, Megaphone, Star, Users, Calendar, CheckCircle2, Info,
} from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { QUERY_TIMING } from '../../lib/queryPolicy';
import { supabase } from '../../lib/supabase';
import { fetchHubAnalytics, hubQueryKeys } from '../../lib/professionalHub';
import type { HubBusinessProfile } from '../../pages/ProfessionalHub';
import { AdComposerModal } from '../ads/AdComposerModal';
import {
  SectionHeading, HubCard, EmptyState, MetricCard, MetricSkeletons, HubButton,
  StatusBadge,
} from './HubPrimitives';
import { cn } from '../../lib/utils';

/**
 * Analytics, and the growth tools that belong next to it.
 *
 * Only metrics the platform actually measures today appear as numbers. Page
 * views and search impressions are NOT measured anywhere in this codebase, so
 * instead of rendering a comforting 0 the section says plainly that they are
 * not measured yet -- a fake zero is worse than an honest gap.
 *
 * "Sponsor my page" lives here rather than occupying prime dashboard space on
 * the public page. The feature is unchanged: the same AdComposerModal, the same
 * pending -> admin review -> active flow.
 */
export function AnalyticsSection({ business }: { business: HubBusinessProfile }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [showComposer, setShowComposer] = useState(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: hubQueryKeys.analytics(user?.id ?? ''),
    queryFn: fetchHubAnalytics,
    enabled: !!user?.id,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });

  const adsKey = ['professional-hub', 'ads', business.id];
  const { data: myAds } = useQuery({
    queryKey: adsKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('advertisements')
        .select('id, title, placement, status, review_note')
        .eq('business_page_id', business.id)
        .order('created_at', { ascending: false })
        .limit(10);
      if (error) throw error;
      return data ?? [];
    },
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

  const months = data?.bookings_by_month ?? [];
  const peak = months.reduce((max, m) => Math.max(max, m.total), 0);

  const funnel = [
    { key: 'followers', label: t('hubFunnelFollowers') || 'Seguidores', value: data?.followers ?? 0, icon: Users },
    { key: 'clients', label: t('hubFunnelClients') || 'Clientes', value: data?.distinct_clients ?? 0, icon: Users },
    { key: 'bookings', label: t('hubFunnelBookings') || 'Marcações', value: data?.bookings_total ?? 0, icon: Calendar },
    { key: 'approved', label: t('hubFunnelApproved') || 'Confirmadas', value: data?.bookings_approved ?? 0, icon: CheckCircle2 },
  ];
  const funnelTop = funnel[0].value || 1;

  return (
    <div className="space-y-8">
      <section>
        <SectionHeading
          title={t('hubNavAnalytics') || 'Análises'}
          description={t('hubAnalyticsDesc') || 'Apenas métricas que a plataforma mede hoje.'}
        />

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {isLoading ? (
            <MetricSkeletons count={4} />
          ) : (
            <>
              <MetricCard
                icon={<Users size={14} />}
                label={t('hubFunnelFollowers') || 'Seguidores'}
                value={data?.followers ?? 0}
              />
              <MetricCard
                icon={<Users size={14} />}
                label={t('hubFunnelClients') || 'Clientes'}
                value={data?.distinct_clients ?? 0}
              />
              <MetricCard
                icon={<Calendar size={14} />}
                label={t('hubFunnelBookings') || 'Marcações'}
                value={data?.bookings_total ?? 0}
              />
              <MetricCard
                icon={<Star size={14} />}
                label={t('hubRating') || 'Avaliação'}
                value={data?.rating ?? '—'}
                hint={`${data?.reviews_count ?? 0} ${t('hubReviews') || 'avaliações'}`}
              />
            </>
          )}
        </div>

        {/* The gap is stated, not papered over with a zero. */}
        <p className="flex items-start gap-2 text-xs font-bold text-muted-foreground mt-3">
          <Info size={13} className="shrink-0 mt-0.5" />
          <span>
            {t('hubViewsNotMeasured')
              || 'Visualizações de página e aparições em pesquisa ainda não são medidas.'}
          </span>
        </p>
      </section>

      <section>
        <SectionHeading title={t('hubFunnel') || 'Percurso até ao cliente'} />
        <HubCard className="p-3 sm:p-4">
          <ul className="space-y-2.5">
            {funnel.map((step) => {
              const Icon = step.icon;
              const pct = Math.min(100, Math.round((step.value / funnelTop) * 100));
              return (
                <li key={step.key}>
                  <div className="flex items-center justify-between gap-3 mb-1">
                    <span className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground min-w-0">
                      <Icon size={12} className="shrink-0" />
                      <span className="truncate">{step.label}</span>
                    </span>
                    <span className="text-sm font-semibold text-foreground tabular-nums shrink-0">
                      {step.value}
                    </span>
                  </div>
                  {/* Decorative bar only: the number above it carries the meaning. */}
                  <div className="h-1.5 rounded-sm bg-surface-2 overflow-hidden" aria-hidden="true">
                    <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </HubCard>
      </section>

      {months.length > 0 && (
        <section>
          <SectionHeading title={t('hubBookingsByMonth') || 'Marcações por mês'} />
          <HubCard className="p-3 sm:p-4">
            <ul className="space-y-2">
              {months.map((m) => (
                <li key={m.month} className="flex items-center gap-3">
                  <span className="text-xs font-bold text-muted-foreground w-16 shrink-0 tabular-nums">
                    {m.month}
                  </span>
                  <div className="h-1.5 rounded-sm bg-surface-2 overflow-hidden flex-1" aria-hidden="true">
                    <div
                      className="h-full bg-accent"
                      style={{ width: `${peak ? Math.round((m.total / peak) * 100) : 0}%` }}
                    />
                  </div>
                  <span className="text-xs font-bold text-foreground tabular-nums shrink-0">
                    {m.approved}/{m.total}
                  </span>
                </li>
              ))}
            </ul>
          </HubCard>
        </section>
      )}

      {/* ---------------- Growth / sponsorship ---------------- */}
      <section>
        <SectionHeading
          title={t('hubGrowth') || 'Crescimento'}
          description={t('sponsoredAdsPitch') || undefined}
          right={
            <HubButton variant="primary" onClick={() => setShowComposer(true)}>
              <Megaphone size={12} />
              {t('sponsorMyPage') || 'Patrocinar a minha página'}
            </HubButton>
          }
        />

        {(myAds?.length ?? 0) > 0 && (
          <HubCard>
            <ul className="divide-y divide-border">
              {myAds!.map((ad: any) => (
                <li key={ad.id} className="flex items-start justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-foreground truncate">
                      {ad.title?.trim() || t('sponsored') || 'Patrocinado'}
                    </p>
                    <p className="text-xs font-bold text-muted-foreground mt-0.5">
                      {ad.placement === 'cover'
                        ? t('profileCover')
                        : ad.placement === 'feed'
                          ? t('feedPlacement')
                          : t('shortsPlacement')}
                    </p>
                    {/* The admin's reason is the only actionable thing on a rejection. */}
                    {ad.status === 'rejected' && ad.review_note && (
                      <p className="text-xs font-semibold text-muted-foreground opacity-80 mt-1">
                        {ad.review_note}
                      </p>
                    )}
                  </div>
                  <StatusBadge
                    tone={ad.status === 'active' ? 'accent' : 'neutral'}
                    label={
                      ad.status === 'active'
                        ? t('adStatusActive') || 'Ativo'
                        : ad.status === 'rejected'
                          ? t('adStatusRejected') || 'Rejeitado'
                          : t('adStatusPending') || 'Pendente'
                    }
                  />
                </li>
              ))}
            </ul>
          </HubCard>
        )}
      </section>

      {showComposer && (
        <AdComposerModal
          mode="business"
          businessPageId={business.id}
          onClose={() => setShowComposer(false)}
          onCreated={() => queryClient.invalidateQueries({ queryKey: adsKey })}
        />
      )}
    </div>
  );
}

export default AnalyticsSection;
