import React, { useState } from 'react';
import { HandHeart, PlusCircle, X } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import {
  useMyHelpRequests, useMyHelpParticipation, useCancelHelpRequest,
} from '../../hooks/queries/useCommunityManagement';
import type { HelpStatus } from '../../lib/communityClient';
import { Badge, EmptyState, SectionCard, errorMessage, formatMoney } from './CommunityShared';
import { Skeleton } from '../ui/Skeleton';
import { CommunityHelpCreateModal, type HelpDraftExisting } from './CommunityHelpCreateModal';

const STATUS_TONE: Record<HelpStatus, 'neutral' | 'accent' | 'danger' | 'muted'> = {
  draft: 'muted',
  pending_review: 'neutral',
  active: 'accent',
  rejected: 'danger',
  suspended: 'danger',
  goal_reached: 'accent',
  closed: 'muted',
  cancelled: 'muted',
};

/** The member's own "Community Help" participation — /profile/community.
 *  Reuses the same design language (SectionCard, Badge, EmptyState) as the
 *  rest of this page rather than introducing a new visual style. */
export function CommunityHelpMemberSection() {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const [editing, setEditing] = useState<HelpDraftExisting | null | undefined>(undefined);

  const requestsQuery = useMyHelpRequests();
  const participationQuery = useMyHelpParticipation();
  const cancelRequest = useCancelHelpRequest();

  const rows = requestsQuery.data ?? [];
  const participation = participationQuery.data;

  const statusLabel = (status: HelpStatus): string => ({
    draft: t('cmHelpStatusDraft'),
    pending_review: t('cmHelpStatusPendingReview'),
    active: t('cmHelpStatusActive'),
    rejected: t('cmHelpStatusRejected'),
    suspended: t('cmHelpStatusSuspended'),
    goal_reached: t('cmHelpStatusGoalReached'),
    closed: t('cmHelpStatusClosed'),
    cancelled: t('cmHelpStatusCancelled'),
  })[status];

  const handleCancel = async (id: string) => {
    try {
      await cancelRequest.mutateAsync({ requestId: id });
      addToast(t('cmHelpCancelled'), 'success');
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  return (
    <SectionCard
      title={t('cmHelpMemberSectionTitle')}
      icon={<HandHeart size={16} className="text-accent" />}
      right={
        <button
          type="button"
          onClick={() => setEditing(null)}
          className="flex items-center gap-1.5 rounded-sm border border-cta bg-cta px-3 py-2 text-xs font-semibold text-cta-foreground transition-all hover:opacity-90 active:scale-95"
        >
          <PlusCircle size={14} /> {t('cmHelpCreateCta')}
        </button>
      }
    >
      {participation && (
        <div className="grid grid-cols-2 gap-px border-b border-border bg-border sm:grid-cols-3">
          <Stat label={t('cmHelpEventContributions')} value={participation.event_contributions_confirmed} />
          <Stat label={t('cmHelpHelpContributions')} value={participation.help_contributions_confirmed} />
          <Stat label={t('cmHelpTotalContributions')} value={participation.total_confirmed} />
        </div>
      )}

      {requestsQuery.isLoading ? (
        <div className="space-y-3 p-4">
          {Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState message={t('cmHelpNoOwnRequests')} />
      ) : (
        <div className="divide-y divide-border">
          {rows.map((row) => (
            <div key={row.id} className="flex items-start justify-between gap-4 p-4 sm:p-5">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate text-sm font-bold text-foreground">{row.title}</p>
                  <Badge tone={STATUS_TONE[row.status]}>{statusLabel(row.status)}</Badge>
                </div>
                <p className="mt-1 text-[11px] font-bold uppercase tracking-wide text-accent">
                  {row.category === 'other' && row.category_other ? row.category_other : t(`cmHelpCategory_${row.category}`)}
                </p>
                <p className="mt-1 text-xs font-semibold text-muted-foreground">
                  {row.city || row.country_name} · {formatMoney(row.confirmed_gross, row.currency, language)} / {formatMoney(row.target_amount, row.currency, language)} ({row.progress_pct}%)
                </p>
                {row.status === 'rejected' && row.rejection_reason && (
                  <p className="mt-1 text-xs font-semibold text-red-500">{row.rejection_reason}</p>
                )}
                {row.status === 'suspended' && row.suspension_reason && (
                  <p className="mt-1 text-xs font-semibold text-red-500">{row.suspension_reason}</p>
                )}
              </div>
              {['draft', 'pending_review', 'active'].includes(row.status) && (
                <button
                  type="button"
                  disabled={cancelRequest.isPending}
                  onClick={() => handleCancel(row.id)}
                  className="flex shrink-0 items-center gap-1 rounded-sm border border-border px-2.5 py-1.5 text-[11px] font-bold text-muted-foreground transition-colors hover:border-red-500/40 hover:text-red-500"
                >
                  <X size={12} /> {t('cancel')}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {editing !== undefined && (
        <CommunityHelpCreateModal
          existing={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => requestsQuery.refetch()}
        />
      )}
    </SectionCard>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-surface p-4 text-center">
      <p className="text-xl font-black text-foreground">{value}</p>
      <p className="mt-0.5 text-[11px] font-bold text-muted-foreground">{label}</p>
    </div>
  );
}
