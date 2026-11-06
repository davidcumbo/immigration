import React, { useState } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import {
  useMyHelpRequests, useMyHelpParticipation, useCancelHelpRequest, useUpdateHelpFulfillmentStage,
} from '../../hooks/queries/useCommunityManagement';
import type { HelpFulfillmentStage, HelpStatus } from '../../lib/communityClient';
import { Badge, EmptyState, FactRows, ListRow, RowsSkeleton, SectionCard, errorMessage, formatDate, secondaryButtonClass } from './CommunityShared';
import { formatMoney } from '../../lib/money';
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

// Independent from `status`/progress: this never reads or writes
// target_amount, confirmed_gross or progress_pct. A request at 100% funded
// can sit at "received" for weeks, and a request at 10% funded can already
// be "resolved" — the two axes are deliberately uncoupled.
const STAGE_RANK: Record<HelpFulfillmentStage, number> = {
  received: 0, resolving: 1, pending_confirmation: 2, resolved: 3,
};

function StageStepButton({
  label, state, onClick, disabled,
}: {
  label: string;
  state: 'done' | 'active' | 'pending' | 'todo';
  onClick?: () => void;
  disabled?: boolean;
}) {
  if (state === 'active' && onClick) {
    return (
      <button type="button" onClick={onClick} disabled={disabled} className="ui-chip ui-chip--sm disabled:opacity-40">
        {label}
      </button>
    );
  }
  return (
    <span className={`ui-chip ui-chip--sm ${state === 'todo' ? 'opacity-50' : 'ui-chip--accent'} ${state === 'pending' ? 'animate-pulse' : ''}`}>
      {label}
    </span>
  );
}

/**
 * Three explicit buttons — RECEBIDO / RESOLVENDO / RESOLVIDO — not a single
 * "advance" button: the requester sees the whole path and clicks through it
 * left to right, one stage unlocking the next. Only ever the requester's own
 * dashboard renders this; community_help_update_stage() enforces the same
 * ownership + forward-only + "never resolved directly" rules server-side
 * regardless of what this component does or doesn't render.
 */
function HelpStageStepper({
  stage, onAdvance, busy,
}: {
  stage: HelpFulfillmentStage;
  onAdvance: (stage: HelpFulfillmentStage) => void;
  busy: boolean;
}) {
  const { t } = useLanguage();
  const rank = STAGE_RANK[stage];

  return (
    <>
      <StageStepButton label={t('cmHelpStageReceived')} state="done" />
      <StageStepButton
        label={t('cmHelpStageResolving')}
        state={rank >= 1 ? 'done' : 'active'}
        onClick={() => onAdvance('resolving')}
        disabled={busy}
      />
      <StageStepButton
        label={rank === 2 ? t('cmHelpStagePendingConfirmation') : t('cmHelpStageResolved')}
        state={rank >= 3 ? 'done' : rank === 2 ? 'pending' : rank === 1 ? 'active' : 'todo'}
        onClick={() => onAdvance('pending_confirmation')}
        disabled={busy}
      />
    </>
  );
}

/** The member's own "Community Help" participation — /profile/community. Reuses the same list
 *  language (SectionCard, ListRow, Badge) as the rest of this page. */
export function CommunityHelpMemberSection() {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const [editing, setEditing] = useState<HelpDraftExisting | null | undefined>(undefined);

  const requestsQuery = useMyHelpRequests();
  const participationQuery = useMyHelpParticipation();
  const cancelRequest = useCancelHelpRequest();
  const updateStage = useUpdateHelpFulfillmentStage();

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

  const handleAdvanceStage = async (id: string, stage: HelpFulfillmentStage) => {
    try {
      await updateStage.mutateAsync({ requestId: id, stage });
      addToast(t('cmHelpStageUpdated'), 'success');
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  return (
    <>
      <SectionCard
        title={t('cmHelpMemberSectionTitle')}
        right={(
          <button type="button" onClick={() => setEditing(null)} className="ui-list-link">
            {t('cmHelpCreateCta')}
          </button>
        )}
      >
        {participation && (
          <FactRows
            rows={[
              { label: t('cmHelpEventContributions'), value: participation.event_contributions_confirmed },
              { label: t('cmHelpHelpContributions'), value: participation.help_contributions_confirmed },
              { label: t('cmHelpTotalContributions'), value: participation.total_confirmed },
            ]}
          />
        )}

        {requestsQuery.isLoading ? (
          <RowsSkeleton rows={2} />
        ) : rows.length === 0 ? (
          <EmptyState message={t('cmHelpNoOwnRequests')} />
        ) : (
          rows.map((row) => row.deleted_at ? (
            <ListRow
              key={row.id}
              title={<span className="line-through">{row.title}</span>}
              hints={[formatDate(row.deleted_at), row.delete_reason]}
              badges={<Badge tone="danger">{t('cmHelpRequestDeleted')}</Badge>}
              muted
            />
          ) : (
            <ListRow
              key={row.id}
              title={row.title}
              hints={[
                `${row.category === 'other' && row.category_other ? row.category_other : t(`cmHelpCategory_${row.category}`)} · ${row.city || row.country_name}`,
                `${formatMoney(row.confirmed_gross, row.currency, language)} / ${formatMoney(row.target_amount, row.currency, language)} (${row.progress_pct}%)`,
                row.status === 'rejected' && row.rejection_reason && <span className="text-error">{row.rejection_reason}</span>,
                row.status === 'suspended' && row.suspension_reason && <span className="text-error">{row.suspension_reason}</span>,
              ]}
              badges={<Badge tone={STATUS_TONE[row.status]}>{statusLabel(row.status)}</Badge>}
              actions={(
                <>
                  {['active', 'goal_reached'].includes(row.status) && (
                    <HelpStageStepper
                      stage={row.fulfillment_stage}
                      busy={updateStage.isPending}
                      onAdvance={(stage) => handleAdvanceStage(row.id, stage)}
                    />
                  )}
                  {['draft', 'pending_review', 'active'].includes(row.status) && (
                    <button
                      type="button"
                      disabled={cancelRequest.isPending}
                      onClick={() => handleCancel(row.id)}
                      className={secondaryButtonClass}
                    >
                      {t('cancel')}
                    </button>
                  )}
                </>
              )}
            />
          ))
        )}
      </SectionCard>

      {editing !== undefined && (
        <CommunityHelpCreateModal
          existing={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => requestsQuery.refetch()}
        />
      )}
    </>
  );
}
