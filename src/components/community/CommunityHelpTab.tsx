import React, { useState } from 'react';
import { HandHeart, Check, X, Ban, RotateCcw, Clock, Coins, Trash2 } from 'lucide-react';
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
import { Skeleton } from '../ui/Skeleton';
import type { CommunityTabProps } from './types';
import type { HelpStatus } from '../../lib/communityClient';
import { ReasonModal } from './CommunityContributionsTab';
import {
  Badge, EmptyState, MobileList, Pagination, ResponsiveTable, SectionCard,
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

function StageBadge({ stage }: { stage: string }) {
  const { t } = useLanguage();
  return (
    <span className="inline-block rounded-sm border border-border bg-surface-2 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
      {helpStageLabel(t, stage)}
    </span>
  );
}

function StatusBadge({ status }: { status: HelpStatus }) {
  const { t } = useLanguage();
  const labels: Record<HelpStatus, string> = {
    draft: t('cmHelpStatusDraft'),
    pending_review: t('cmHelpStatusPendingReview'),
    active: t('cmHelpStatusActive'),
    rejected: t('cmHelpStatusRejected'),
    suspended: t('cmHelpStatusSuspended'),
    goal_reached: t('cmHelpStatusGoalReached'),
    closed: t('cmHelpStatusClosed'),
    cancelled: t('cmHelpStatusCancelled'),
  };
  return <Badge tone={STATUS_TONE[status]}>{labels[status]}</Badge>;
}

export function CommunityHelpTab({ context, scope }: CommunityTabProps) {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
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

  if (!enabled) return <EmptyState message={t('cmSelectCountry')} />;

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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => { setView('requests'); setOffset(0); }}
          className={filterToggleClassName(view === 'requests')}
        >
          <HandHeart size={12} className="mr-1 inline" /> {t('cmHelpTabRequests')}
        </button>
        <button
          type="button"
          onClick={() => { setView('contributions'); setOffset(0); }}
          className={filterToggleClassName(view === 'contributions')}
        >
          <Coins size={12} className="mr-1 inline" /> {t('cmHelpTabContributions')}
        </button>
      </div>

      {view === 'requests' ? (
        <SectionCard
          title={t('cmHelpTabRequests')}
          icon={<HandHeart size={16} className="text-accent shrink-0" />}
          right={
            <div className="flex flex-wrap gap-2">
              {statusOptions.map((value) => (
                <button
                  key={value ?? 'all'}
                  type="button"
                  onClick={() => { setStatusFilter(value); setOffset(0); }}
                  className={filterToggleClassName(statusFilter === value)}
                >
                  {value ? <StatusBadgeLabel status={value} /> : t('all')}
                </button>
              ))}
            </div>
          }
        >
          {queueQuery.isLoading ? (
            <div className="p-4 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : queueQuery.error ? (
            <EmptyState message={t('cmForbidden')} />
          ) : rows.length === 0 ? (
            <EmptyState message={t('cmHelpNoRequests')} />
          ) : (
            <>
              <ResponsiveTable
                head={
                  <>
                    <th className="px-6 py-3">{t('cmMember')}</th>
                    <th className="px-6 py-3">{t('cmHelpTitle')}</th>
                    <th className="px-6 py-3">{t('city')}</th>
                    <th className="px-6 py-3">{t('status')}</th>
                    <th className="px-6 py-3 text-right">{t('cmHelpProgress')}</th>
                    <th className="px-6 py-3 text-right">&nbsp;</th>
                  </>
                }
              >
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="px-6 py-4 text-sm font-semibold text-foreground">
                      <Link to={`/profile/${row.requester_id}`} className="hover:text-accent transition-colors">
                        {displayName({ full_name: row.requester_name, username: row.requester_username })}
                      </Link>
                    </td>
                    <td className="px-6 py-4 text-sm font-semibold text-muted-foreground max-w-xs truncate">
                      {row.title}
                      <span className="block text-[11px] font-bold uppercase tracking-wide text-accent">
                        {categoryLabel(t, row)}
                      </span>
                      <span className="block text-xs font-bold text-muted-foreground/70">
                        {formatDateTime(row.submitted_at, language)}
                      </span>
                    </td>
                    <td className="px-6 py-4 text-sm font-semibold text-muted-foreground">
                      {row.city || row.country_name}
                    </td>
                    <td className="px-6 py-4 space-y-1">
                      <StatusBadge status={row.status} />
                      {['active', 'goal_reached'].includes(row.status) && (
                        <div><StageBadge stage={row.fulfillment_stage} /></div>
                      )}
                    </td>
                    <td className="px-6 py-4 text-sm font-semibold text-accent text-right whitespace-nowrap">
                      {formatMoney(row.confirmed_gross, row.currency, language)}
                      {' / '}
                      {formatMoney(row.target_amount, row.currency, language)}
                      <span className="block text-xs font-bold text-muted-foreground">{row.progress_pct}%</span>
                    </td>
                    <td className="px-6 py-4 text-right">
                      {canManage ? (
                        <RowActions
                          row={row}
                          onApprove={() => approve(row.id)}
                          onReject={() => setRejecting({ id: row.id, name: row.title })}
                          onSuspend={() => setSuspending({ id: row.id, name: row.title })}
                          onRestore={() => doRestore(row.id)}
                          onDelete={() => setDeleting({ id: row.id, name: row.title })}
                          onConfirmResolution={() => doConfirmResolution(row.id, 'approve')}
                          onRejectResolution={() => doConfirmResolution(row.id, 'reject')}
                          busy={review.isPending || suspend.isPending || restore.isPending || deleteRequest.isPending || confirmResolution.isPending}
                        />
                      ) : (
                        <Badge tone="muted">{t('cmContribReadOnly')}</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </ResponsiveTable>

              <MobileList>
                {rows.map((row) => (
                  <div key={row.id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-semibold text-foreground truncate">{row.title}</p>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <StatusBadge status={row.status} />
                        {['active', 'goal_reached'].includes(row.status) && <StageBadge stage={row.fulfillment_stage} />}
                      </div>
                    </div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-accent">{categoryLabel(t, row)}</p>
                    <p className="text-xs font-bold text-muted-foreground">
                      {displayName({ full_name: row.requester_name, username: row.requester_username })} · {row.city || row.country_name}
                    </p>
                    <p className="text-xs font-bold text-accent">
                      {formatMoney(row.confirmed_gross, row.currency, language)} / {formatMoney(row.target_amount, row.currency, language)} ({row.progress_pct}%)
                    </p>
                    {canManage && (
                      <div className="pt-1">
                        <RowActions
                          row={row}
                          onApprove={() => approve(row.id)}
                          onReject={() => setRejecting({ id: row.id, name: row.title })}
                          onSuspend={() => setSuspending({ id: row.id, name: row.title })}
                          onRestore={() => doRestore(row.id)}
                          onDelete={() => setDeleting({ id: row.id, name: row.title })}
                          onConfirmResolution={() => doConfirmResolution(row.id, 'approve')}
                          onRejectResolution={() => doConfirmResolution(row.id, 'reject')}
                          busy={review.isPending || suspend.isPending || restore.isPending || deleteRequest.isPending || confirmResolution.isPending}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </MobileList>

              <Pagination
                offset={offset}
                limit={PAGE_SIZE}
                total={rows[0]?.total_count ?? 0}
                onChange={setOffset}
                labels={{ previous: t('cmPrevious'), next: t('cmNext'), range: (from, to, n) => `${from}–${to} / ${n}` }}
              />
            </>
          )}
        </SectionCard>
      ) : (
        <SectionCard
          title={t('cmHelpTabContributions')}
          icon={<Clock size={16} className="text-accent shrink-0" />}
        >
          {pendingContribQuery.isLoading ? (
            <div className="p-4 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : pendingContribQuery.error ? (
            <EmptyState message={t('cmForbidden')} />
          ) : contribRows.length === 0 ? (
            <EmptyState message={t('cmContribNoRequests')} />
          ) : (
            <>
              <ResponsiveTable
                head={
                  <>
                    <th className="px-6 py-3">{t('cmMember')}</th>
                    <th className="px-6 py-3">{t('cmHelpTitle')}</th>
                    <th className="px-6 py-3">{t('cmContribRequestedAt')}</th>
                    <th className="px-6 py-3 text-right">{t('cmContribAmount')}</th>
                    <th className="px-6 py-3 text-right">&nbsp;</th>
                  </>
                }
              >
                {contribRows.map((row) => (
                  <tr key={row.contribution_id}>
                    <td className="px-6 py-4 text-sm font-semibold text-foreground">
                      <Link to={`/profile/${row.user_id}`} className="hover:text-accent transition-colors">
                        {displayName(row)}
                      </Link>
                    </td>
                    <td className="px-6 py-4 text-sm font-semibold text-muted-foreground">{row.help_request_title}</td>
                    <td className="px-6 py-4 text-xs font-bold text-muted-foreground">
                      {formatDateTime(row.declared_at, language)}
                    </td>
                    <td className="px-6 py-4 text-sm font-semibold text-accent text-right whitespace-nowrap">
                      {formatMoney(row.amount, row.currency, language)}
                    </td>
                    <td className="px-6 py-4 text-right">
                      {canManage ? (
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={confirmContrib.isPending}
                            onClick={() => doConfirmContrib(row.contribution_id)}
                            className={primaryButtonClass}
                          >
                            <Check size={13} /> {t('cmContribApprove')}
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
                            <X size={13} /> {t('cmContribReject')}
                          </button>
                        </div>
                      ) : (
                        <Badge tone="muted">{t('cmContribReadOnly')}</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </ResponsiveTable>

              <MobileList>
                {contribRows.map((row) => (
                  <div key={row.contribution_id} className="p-4 space-y-2">
                    <p className="text-sm font-semibold text-foreground truncate">{displayName(row)}</p>
                    <p className="text-xs font-bold text-muted-foreground">{row.help_request_title}</p>
                    <Badge tone="accent">{formatMoney(row.amount, row.currency, language)}</Badge>
                    {canManage && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <button
                          type="button"
                          disabled={confirmContrib.isPending}
                          onClick={() => doConfirmContrib(row.contribution_id)}
                          className={primaryButtonClass}
                        >
                          <Check size={13} /> {t('cmContribApprove')}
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
                          <X size={13} /> {t('cmContribReject')}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </MobileList>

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
      )}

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

function StatusBadgeLabel({ status }: { status: HelpStatus }) {
  return <StatusBadge status={status} />;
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
      <Trash2 size={13} /> {t('cmHelpDelete')}
    </button>
  );
  if (row.status === 'pending_review') {
    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <button type="button" disabled={busy} onClick={onApprove} className={primaryButtonClass}>
          <Check size={13} /> {t('cmContribApprove')}
        </button>
        <button type="button" disabled={busy} onClick={onReject} className={secondaryButtonClass}>
          <X size={13} /> {t('cmContribReject')}
        </button>
        {deleteButton}
      </div>
    );
  }
  if (row.status === 'active' || row.status === 'goal_reached') {
    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        {row.fulfillment_stage === 'pending_confirmation' && (
          <>
            <button type="button" disabled={busy} onClick={onConfirmResolution} className={primaryButtonClass}>
              <Check size={13} /> {t('cmHelpStageConfirmResolved')}
            </button>
            <button type="button" disabled={busy} onClick={onRejectResolution} className={secondaryButtonClass}>
              <X size={13} /> {t('cmHelpStageRejectResolution')}
            </button>
          </>
        )}
        <button type="button" disabled={busy} onClick={onSuspend} className={secondaryButtonClass}>
          <Ban size={13} /> {t('cmHelpSuspend')}
        </button>
        {deleteButton}
      </div>
    );
  }
  if (row.status === 'suspended') {
    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <button type="button" disabled={busy} onClick={onRestore} className={secondaryButtonClass}>
          <RotateCcw size={13} /> {t('cmHelpRestore')}
        </button>
        {deleteButton}
      </div>
    );
  }
  if (['rejected', 'closed', 'cancelled', 'draft'].includes(row.status)) {
    return <div className="flex flex-wrap items-center justify-end gap-1.5">{deleteButton}</div>;
  }
  return null;
}
