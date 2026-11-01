import React, { useState } from 'react';
import { HandHeart } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import {
  useHelpLeaderQueue,
  useHelpPendingContributions,
  useReviewHelpRequest,
  useSuspendHelpRequest,
  useRestoreHelpRequest,
  useDeleteHelpRequest,
  useConfirmHelpResolution,
  useConfirmHelpContribution,
  useRejectHelpContribution,
  useVoidContribution,
} from '../../hooks/queries/useCommunityManagement';
import { can } from '../../lib/communityPermissions';
import { filterToggleClassName } from '../ui/PageFilters';
import { UiEmptyState } from '../ui/Surface';
import type { CommunityTabProps } from './types';
import type { HelpStatus } from '../../lib/communityClient';
import { ReasonModal } from './CommunityContributionsTab';
import {
  Badge, EmptyState, ListRow, Pagination, PersonLead, RowsSkeleton, SectionCard,
  displayName, errorMessage, formatDateTime, helpStageLabel, primaryButtonClass, secondaryButtonClass,
} from './CommunityShared';
import { formatMoney } from '../../lib/money';

const PAGE_SIZE = 25;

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

function categoryLabel(t: (key: string) => string, row: { category: string; category_other: string | null }): string {
  return row.category === 'other' && row.category_other ? row.category_other : t(`cmHelpCategory_${row.category}`);
}

function useStatusLabels(): Record<HelpStatus, string> {
  const { t } = useLanguage();
  return {
    draft: t('cmHelpStatusDraft'),
    pending_review: t('cmHelpStatusPendingReview'),
    active: t('cmHelpStatusActive'),
    rejected: t('cmHelpStatusRejected'),
    suspended: t('cmHelpStatusSuspended'),
    goal_reached: t('cmHelpStatusGoalReached'),
    closed: t('cmHelpStatusClosed'),
    cancelled: t('cmHelpStatusCancelled'),
  };
}

export function CommunityHelpTab({ context, scope }: CommunityTabProps) {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const statusLabels = useStatusLabels();
  const [view, setView] = useState<'requests' | 'contributions'>('requests');
  const [statusFilter, setStatusFilter] = useState<HelpStatus | null>('pending_review');
  const [offset, setOffset] = useState(0);
  const [rejecting, setRejecting] = useState<{ id: string; name: string } | null>(null);
  const [suspending, setSuspending] = useState<{ id: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; name: string } | null>(null);
  const [rejectingContrib, setRejectingContrib] = useState<{ id: string; name: string; amount: string } | null>(null);
  const [voidingContrib, setVoidingContrib] = useState<{ id: string; name: string; amount: string } | null>(null);

  const enabled = !!scope.countryId;
  const canManage = can(context, 'community.help.manage', { countryId: scope.countryId, city: scope.city });

  const queueQuery = useHelpLeaderQueue(
    { countryId: scope.countryId, city: scope.city, status: statusFilter, limit: PAGE_SIZE, offset: view === 'requests' ? offset : 0 },
    enabled && view === 'requests',
  );
  const pendingContribQuery = useHelpPendingContributions(
    { countryId: scope.countryId, city: scope.city, limit: PAGE_SIZE, offset: view === 'contributions' ? offset : 0 },
    enabled && view === 'contributions',
  );

  const review = useReviewHelpRequest();
  const suspend = useSuspendHelpRequest();
  const restore = useRestoreHelpRequest();
  const deleteRequest = useDeleteHelpRequest();
  const confirmResolution = useConfirmHelpResolution();
  const confirmContrib = useConfirmHelpContribution();
  const rejectContrib = useRejectHelpContribution();
  const voidContrib = useVoidContribution();

  if (!enabled) return <UiEmptyState icon={<HandHeart size={26} />} title={t('cmSelectCountry')} />;

  const rows = queueQuery.data ?? [];
  const contribRows = pendingContribQuery.data ?? [];

  const approve = async (id: string) => {
    try {
      await review.mutateAsync({ requestId: id, decision: 'approve' });
      addToast(t('cmHelpApproved'), 'success');
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  const reject = async (id: string, note: string) => {
    try {
      await review.mutateAsync({ requestId: id, decision: 'reject', note });
      addToast(t('cmHelpRejected'), 'success');
      setRejecting(null);
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  const doSuspend = async (id: string, reason: string) => {
    try {
      await suspend.mutateAsync({ requestId: id, reason });
      addToast(t('cmHelpSuspended'), 'success');
      setSuspending(null);
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  const doRestore = async (id: string) => {
    try {
      await restore.mutateAsync(id);
      addToast(t('cmHelpRestored'), 'success');
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  const doDelete = async (id: string, reason: string) => {
    try {
      await deleteRequest.mutateAsync({ requestId: id, reason: reason || null });
      addToast(t('cmHelpDeleted'), 'success');
      setDeleting(null);
    } catch (err) {
      // e.g. P0001 "Este pedido tem contribuições associadas e não pode ser
      // eliminado" -- the ledger-preserving refusal surfaces here verbatim.
      addToast(errorMessage(err, t), 'error');
    }
  };

  const doConfirmResolution = async (id: string, decision: 'approve' | 'reject') => {
    try {
      await confirmResolution.mutateAsync({ requestId: id, decision });
      addToast(t(decision === 'approve' ? 'cmHelpStageResolutionConfirmed' : 'cmHelpStageResolutionRejected'), 'success');
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  const doConfirmContrib = async (id: string) => {
    try {
      await confirmContrib.mutateAsync({ contributionId: id });
      addToast(t('cmContribApproved'), 'success');
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  const doRejectContrib = async (id: string, reason: string) => {
    try {
      await rejectContrib.mutateAsync({ contributionId: id, reason });
      addToast(t('cmContribRejected'), 'success');
      setRejectingContrib(null);
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  const doVoidContrib = async (id: string, reason: string) => {
    try {
      await voidContrib.mutateAsync({ contributionId: id, reason });
      addToast(t('cmContribVoided'), 'success');
      setVoidingContrib(null);
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  const statusOptions: (HelpStatus | null)[] = [
    'pending_review', 'active', 'goal_reached', 'suspended', 'rejected', 'closed', 'cancelled', null,
  ];
  const busy = review.isPending || suspend.isPending || restore.isPending || deleteRequest.isPending || confirmResolution.isPending;

  return (
    <div className="ui-list-page">
      <SectionCard
        title={view === 'requests' ? t('cmHelpTabRequests') : t('cmHelpTabContributions')}
        toolbar={
          <div className="flex flex-col gap-2">
            <div className="ui-chips">
            <button
              type="button"
              onClick={() => { setView('requests'); setOffset(0); }}
              className={filterToggleClassName(view === 'requests')}
            >
              {t('cmHelpTabRequests')}
            </button>
            <button
              type="button"
              onClick={() => { setView('contributions'); setOffset(0); }}
              className={filterToggleClassName(view === 'contributions')}
            >
              {t('cmHelpTabContributions')}
            </button>
            </div>
            {view === 'requests' && (
              <div className="ui-chips">
                {statusOptions.map((value) => (
                  <button
                    key={value ?? 'all'}
                    type="button"
                    onClick={() => { setStatusFilter(value); setOffset(0); }}
                    className={filterToggleClassName(statusFilter === value)}
                  >
                    {value ? statusLabels[value] : t('all')}
                  </button>
                ))}
              </div>
            )}
          </div>
        }
      >
        {view === 'requests' ? (
          queueQuery.isLoading ? (
            <RowsSkeleton rows={4} />
          ) : queueQuery.error ? (
            <EmptyState message={t('cmForbidden')} />
          ) : rows.length === 0 ? (
            <EmptyState message={t('cmHelpNoRequests')} />
          ) : (
            <>
              {rows.map((row) => (
                <ListRow
                  key={row.id}
                  lead={<PersonLead url={row.requester_avatar_url} />}
                  title={row.title}
                  hints={[
                    <Link key="who" to={`/profile/${row.requester_id}`} className="text-inherit">
                      {displayName({ full_name: row.requester_name, username: row.requester_username })} · {row.city || row.country_name}
                    </Link>,
                    `${categoryLabel(t, row)} · ${formatDateTime(row.submitted_at, language)}`,
                    `${formatMoney(row.confirmed_gross, row.currency, language)} / ${formatMoney(row.target_amount, row.currency, language)} (${row.progress_pct}%)`,
                    ['active', 'goal_reached'].includes(row.status) && helpStageLabel(t, row.fulfillment_stage),
                  ]}
                  badges={<Badge tone={STATUS_TONE[row.status]}>{statusLabels[row.status]}</Badge>}
                  actions={canManage ? (
                    <RowActions
                      row={row}
                      onApprove={() => approve(row.id)}
                      onReject={() => setRejecting({ id: row.id, name: row.title })}
                      onSuspend={() => setSuspending({ id: row.id, name: row.title })}
                      onRestore={() => doRestore(row.id)}
                      onDelete={() => setDeleting({ id: row.id, name: row.title })}
                      onConfirmResolution={() => doConfirmResolution(row.id, 'approve')}
                      onRejectResolution={() => doConfirmResolution(row.id, 'reject')}
                      busy={busy}
                    />
                  ) : <Badge tone="muted">{t('cmContribReadOnly')}</Badge>}
                />
              ))}
              <Pagination
                offset={offset}
                limit={PAGE_SIZE}
                total={rows[0]?.total_count ?? 0}
                onChange={setOffset}
                labels={{ previous: t('cmPrevious'), next: t('cmNext'), range: (from, to, n) => `${from}–${to} / ${n}` }}
              />
            </>
          )
        ) : pendingContribQuery.isLoading ? (
          <RowsSkeleton rows={4} />
        ) : pendingContribQuery.error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : contribRows.length === 0 ? (
          <EmptyState message={t('cmContribNoRequests')} />
        ) : (
          <>
            {contribRows.map((row) => (
              <ListRow
                key={row.contribution_id}
                lead={<PersonLead url={row.avatar_url} />}
                title={<Link to={`/profile/${row.user_id}`} className="text-inherit">{displayName(row)}</Link>}
                hints={[row.help_request_title, formatDateTime(row.declared_at, language)]}
                trailing={<span className="ui-list-value">{formatMoney(row.amount, row.currency, language)}</span>}
                actions={canManage ? (
                  <>
                    <button
                      type="button"
                      disabled={confirmContrib.isPending}
                      onClick={() => doConfirmContrib(row.contribution_id)}
                      className={primaryButtonClass}
                    >
                      {t('cmContribApprove')}
                    </button>
                    <button
                      type="button"
                      disabled={rejectContrib.isPending}
                      onClick={() => setRejectingContrib({
                        id: row.contribution_id, name: displayName(row),
                        amount: formatMoney(row.amount, row.currency, language),
                      })}
                      className={secondaryButtonClass}
                    >
                      {t('cmContribReject')}
                    </button>
                  </>
                ) : <Badge tone="muted">{t('cmContribReadOnly')}</Badge>}
              />
            ))}
            <Pagination
              offset={offset}
              limit={PAGE_SIZE}
              total={contribRows[0]?.total_count ?? 0}
              onChange={setOffset}
              labels={{ previous: t('cmPrevious'), next: t('cmNext'), range: (from, to, n) => `${from}–${to} / ${n}` }}
            />
          </>
        )}
      </SectionCard>

      {rejecting && (
        <ReasonModal
          title={t('cmHelpReject')}
          description={rejecting.name}
          label={t('cmHelpRejectReason')}
          confirmLabel={t('cmHelpReject')}
          required
          busy={review.isPending}
          onCancel={() => setRejecting(null)}
          onConfirm={(note) => reject(rejecting.id, note)}
        />
      )}

      {suspending && (
        <ReasonModal
          title={t('cmHelpSuspend')}
          description={suspending.name}
          label={t('cmHelpSuspendReason')}
          confirmLabel={t('cmHelpSuspend')}
          required
          busy={suspend.isPending}
          onCancel={() => setSuspending(null)}
          onConfirm={(reason) => doSuspend(suspending.id, reason)}
        />
      )}

      {rejectingContrib && (
        <ReasonModal
          title={t('cmContribReject')}
          description={`${rejectingContrib.name} · ${rejectingContrib.amount}`}
          label={t('cmContribRejectNote')}
          confirmLabel={t('cmContribReject')}
          required
          busy={rejectContrib.isPending}
          onCancel={() => setRejectingContrib(null)}
          onConfirm={(reason) => doRejectContrib(rejectingContrib.id, reason)}
        />
      )}

      {deleting && (
        <ReasonModal
          title={t('cmHelpDelete')}
          description={deleting.name}
          label={t('cmHelpDeleteReason')}
          hint={t('cmHelpDeleteHint')}
          confirmLabel={t('cmHelpDelete')}
          required={false}
          busy={deleteRequest.isPending}
          onCancel={() => setDeleting(null)}
          onConfirm={(reason) => doDelete(deleting.id, reason)}
        />
      )}

      {voidingContrib && (
        <ReasonModal
          title={t('cmContribVoid')}
          description={`${voidingContrib.name} · ${voidingContrib.amount}`}
          label={t('cmContribVoidReason')}
          hint={t('cmContribVoidHint')}
          confirmLabel={t('cmContribVoid')}
          required
          busy={voidContrib.isPending}
          onCancel={() => setVoidingContrib(null)}
          onConfirm={(reason) => doVoidContrib(voidingContrib.id, reason)}
        />
      )}
    </div>
  );
}

function RowActions({
  row, onApprove, onReject, onSuspend, onRestore, onDelete, onConfirmResolution, onRejectResolution, busy,
}: {
  row: { id: string; status: HelpStatus; fulfillment_stage: string };
  onApprove: () => void;
  onReject: () => void;
  onSuspend: () => void;
  onRestore: () => void;
  onDelete: () => void;
  onConfirmResolution: () => void;
  onRejectResolution: () => void;
  busy: boolean;
}) {
  const { t } = useLanguage();
  const deleteButton = (
    <button type="button" disabled={busy} onClick={onDelete} className={secondaryButtonClass}>
      {t('cmHelpDelete')}
    </button>
  );
  if (row.status === 'pending_review') {
    return (
      <>
        <button type="button" disabled={busy} onClick={onApprove} className={primaryButtonClass}>
          {t('cmContribApprove')}
        </button>
        <button type="button" disabled={busy} onClick={onReject} className={secondaryButtonClass}>
          {t('cmContribReject')}
        </button>
        {deleteButton}
      </>
    );
  }
  if (row.status === 'active' || row.status === 'goal_reached') {
    return (
      <>
        {row.fulfillment_stage === 'pending_confirmation' && (
          <>
            <button type="button" disabled={busy} onClick={onConfirmResolution} className={primaryButtonClass}>
              {t('cmHelpStageConfirmResolved')}
            </button>
            <button type="button" disabled={busy} onClick={onRejectResolution} className={secondaryButtonClass}>
              {t('cmHelpStageRejectResolution')}
            </button>
          </>
        )}
        <button type="button" disabled={busy} onClick={onSuspend} className={secondaryButtonClass}>
          {t('cmHelpSuspend')}
        </button>
        {deleteButton}
      </>
    );
  }
  if (row.status === 'suspended') {
    return (
      <>
        <button type="button" disabled={busy} onClick={onRestore} className={secondaryButtonClass}>
          {t('cmHelpRestore')}
        </button>
        {deleteButton}
      </>
    );
  }
  if (['rejected', 'closed', 'cancelled', 'draft'].includes(row.status)) {
    return deleteButton;
  }
  return null;
}
