import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calendar, Check, X, MessageSquare, CheckCircle2, AlertCircle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { QUERY_TIMING } from '../../lib/queryPolicy';
import { formatBookingSlot, hubQueryKeys } from '../../lib/professionalHub';
import { bookingErrorMessageKey } from '../../lib/bookings';
import type { HubBusinessProfile } from '../../pages/ProfessionalHub';
import { cn } from '../../lib/utils';
import { openMessages } from '../../lib/desktopMessages';
import { Avatar } from '../Avatar';
import { JoinSessionButton } from '../mentoring/JoinSessionButton';
import { TimezoneCard } from '../mentoring/TimezoneCard';
import {
  SectionHeading, HubCard, EmptyState, RowSkeletons, StatusBadge, HubButton,
} from './HubPrimitives';

type RangeKey = 'today' | 'week' | 'month' | 'pending';

interface ScheduleBooking {
  id: string;
  status: string | null;
  booking_date: string | null;
  booking_time: string | null;
  user_id: string | null;
  user: { full_name: string | null; avatar_url: string | null } | null;
  service: { title: string | null } | null;
}

function toDateOnly(value: string | null): string | null {
  if (!value) return null;
  return value.slice(0, 10);
}

export function ScheduleSection({ business }: { business: HubBusinessProfile }) {
  const { t } = useLanguage();
  const { user } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [range, setRange] = useState<RangeKey>('today');

  const { data: bookings, isLoading, isError } = useQuery<ScheduleBooking[]>({
    queryKey: ['business-bookings', business.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('bookings')
        .select(
          'id, status, booking_date, booking_time, user_id, user:profiles(full_name, avatar_url), service:services(title)',
        )
        .eq('business_id', business.id)
        .order('booking_date', { ascending: true });
      if (error) throw error;
      return (data ?? []) as unknown as ScheduleBooking[];
    },
    enabled: !!business.id,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  });

  const updateStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      // Ownership is enforced by the bookings RLS policy, which only lets the
      // owning business (or the booking's own user) update the row -- the id
      // here is never trusted as proof of anything on its own.
      const { error } = await supabase.from('bookings').update({ status }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['business-bookings', business.id] });
      queryClient.invalidateQueries({ queryKey: hubQueryKeys.overview(user?.id ?? '') });
      addToast(t('hubBookingUpdated') || 'Marcação atualizada.', 'success');
    },
    // The database decides (one confirmed booking per hour); say which rule refused it.
    onError: (err) => addToast(t(bookingErrorMessageKey(err, 'hubBookingUpdateError')) || 'Não foi possível atualizar.', 'error'),
  });

  const filtered = useMemo(() => {
    const rows = bookings ?? [];
    if (range === 'pending') return rows.filter((b) => b.status === 'pending');

    const today = new Date();
    const todayStr = today.toISOString().slice(0, 10);
    const horizon = new Date(today);
    if (range === 'week') horizon.setDate(horizon.getDate() + 7);
    else if (range === 'month') horizon.setMonth(horizon.getMonth() + 1);
    const horizonStr = horizon.toISOString().slice(0, 10);

    return rows.filter((b) => {
      const d = toDateOnly(b.booking_date);
      if (!d) return false;
      if (b.status === 'rejected' || b.status === 'cancelled') return false;
      return d >= todayStr && d <= horizonStr;
    });
  }, [bookings, range]);

  const ranges: { id: RangeKey; label: string }[] = [
    { id: 'today', label: t('hubRangeToday') || 'Hoje' },
    { id: 'week', label: t('hubRangeWeek') || 'Semana' },
    { id: 'month', label: t('hubRangeMonth') || 'Mês' },
    { id: 'pending', label: t('hubRangePending') || 'Pendentes' },
  ];

  if (isError) {
    return (
      <EmptyState
        icon={<AlertCircle size={16} />}
        title={t('hubLoadError') || 'Não foi possível carregar os dados. Tente novamente.'}
      />
    );
  }

  return (
    <div className="space-y-4">
      <SectionHeading
        title={t('hubNavSchedule') || 'Agenda'}
        description={t('hubScheduleDesc') || 'As suas marcações, no sistema de reservas existente.'}
      />

      {/* Video sessions need the business's time zone; the card draws nothing while the feature is off. */}
      <TimezoneCard timeZone={business.timezone} />

      <div
        role="tablist"
        aria-label={t('hubScheduleRange') || 'Intervalo'}
        className="flex gap-1 overflow-x-auto -mx-1 px-1"
      >
        {ranges.map((r) => (
          <button
            key={r.id}
            role="tab"
            aria-selected={range === r.id}
            onClick={() => setRange(r.id)}
            className={cn(
              'shrink-0 px-3 py-1.5 rounded-sm border text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
              range === r.id
                ? 'bg-accent/10 border-accent/20 text-accent'
                : 'bg-surface border-border text-muted-foreground hover:text-foreground',
            )}
          >
            {r.label}
          </button>
        ))}
      </div>

      <HubCard>
        {isLoading ? (
          <RowSkeletons count={4} />
        ) : filtered.length === 0 ? (
          <div className="p-3">
            <EmptyState
              icon={<Calendar size={16} />}
              title={
                range === 'pending'
                  ? t('hubNoPending') || 'Sem pedidos pendentes.'
                  : t('hubNoAppointmentsRange') || 'Sem marcações neste intervalo.'
              }
            />
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {filtered.map((b) => (
              <li key={b.id} className="p-3">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-full overflow-hidden border border-border shrink-0">
                    <Avatar src={b.user?.avatar_url ?? ''} className="w-full h-full" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-foreground break-words">
                      {b.user?.full_name || t('hubUnknownClient') || 'Cliente'}
                    </p>
                    <p className="text-xs font-bold text-muted-foreground break-words">
                      {b.service?.title || t('hubNoService') || 'Sem serviço'} ·{' '}
                      {formatBookingSlot(b.booking_date, b.booking_time)}
                    </p>
                  </div>
                  <StatusBadge
                    tone={b.status === 'approved' ? 'accent' : 'neutral'}
                    icon={b.status === 'approved' ? <CheckCircle2 size={11} /> : undefined}
                    label={
                      b.status === 'approved'
                        ? t('confirmed') || 'Confirmada'
                        : b.status === 'completed'
                          ? t('hubStageCompleted') || 'Concluída'
                          : t('pending') || 'Pendente'
                    }
                  />
                </div>

                {/* Actions wrap onto their own rows on a narrow phone instead of
                    squeezing the name column. */}
                <div className="flex flex-wrap items-center gap-2 mt-2 sm:pl-11">
                  {b.user_id && (
                    <HubButton
                      onClick={() =>
                        openMessages(navigate, `/messages?type=user&id=${b.user_id}&businessId=${business.id}`)
                      }
                    >
                      <MessageSquare size={13} />
                      {t('message') || 'Mensagem'}
                    </HubButton>
                  )}
                  {b.status === 'pending' && (
                    <>
                      <HubButton
                        variant="primary"
                        disabled={updateStatus.isPending}
                        onClick={() => updateStatus.mutate({ id: b.id, status: 'approved' })}
                      >
                        <Check size={13} />
                        {t('approve') || 'Aprovar'}
                      </HubButton>
                      <HubButton
                        disabled={updateStatus.isPending}
                        onClick={() => updateStatus.mutate({ id: b.id, status: 'rejected' })}
                      >
                        <X size={13} />
                        {t('reject') || 'Recusar'}
                      </HubButton>
                    </>
                  )}
                  {b.status === 'approved' && (
                    <>
                      <JoinSessionButton bookingId={b.id} />
                      <HubButton
                        disabled={updateStatus.isPending}
                        onClick={() => updateStatus.mutate({ id: b.id, status: 'completed' })}
                      >
                        <CheckCircle2 size={13} />
                        {t('hubMarkCompleted') || 'Concluir'}
                      </HubButton>
                      <HubButton
                        disabled={updateStatus.isPending}
                        onClick={() => updateStatus.mutate({ id: b.id, status: 'cancelled' })}
                      >
                        <X size={13} />
                        {t('cancel') || 'Cancelar'}
                      </HubButton>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </HubCard>
    </div>
  );
}

export default ScheduleSection;
