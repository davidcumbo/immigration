import React, { useState } from 'react';
import { Coins } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import {
  useCommunityContributions,
  useCommunityContributionTotals,
  useCommunityPendingRequests,
  useReviewParticipation,
  useVoidContribution,
} from '../../hooks/queries/useCommunityManagement';
import { can } from '../../lib/communityPermissions';
import { filterToggleClassName } from '../ui/PageFilters';
import { UiEmptyState, UiField } from '../ui/Surface';
import { CommunityModal } from './CommunityModal';
import type { CommunityTabProps } from './types';
import type { ContributionCurrencyTotal } from '../../lib/communityClient';
import { formatMoney } from '../../lib/money';
import {
  Badge, EmptyState, FactRows, ListRow, Pagination, PersonLead, RowsSkeleton, SectionCard,
  displayName, errorMessage, formatDate, formatDateTime, primaryButtonClass, secondaryButtonClass,
} from './CommunityShared';

const PAGE_SIZE = 25;

/** The money per currency, never added across them. */
function totalsText(totals: ContributionCurrencyTotal[], locale?: string): string {
  return totals.length === 0 ? '—' : totals.map((row) => formatMoney(row.total, row.currency, locale)).join(' · ');
}

export function CommunityContributionsTab({ context, scope }: CommunityTabProps) {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const [view, setView] = useState<'pending' | 'ledger'>('pending');
  const [offset, setOffset] = useState(0);
  const [statusFilter, setStatusFilter] = useState<'confirmed' | 'voided' | 'all'>('confirmed');
  const [reviewing, setReviewing] = useState<{ id: string; name: string; amount: string } | null>(null);
  const [voiding, setVoiding] = useState<{ id: string; name: string; amount: string } | null>(null);

  // An Organizer has no country scope: the RPCs ignore these filters and return
  // exactly the events they run.
  const isOrganizer = context.role === 'organizer';
  const enabled = isOrganizer || !!scope.countryId;
  const countryId = isOrganizer ? null : scope.countryId;
  const canManage = can(context, 'community.contributions.manage', {
    countryId: scope.countryId,
    city: scope.city,
  }) || isOrganizer;

  const totalsQuery = useCommunityContributionTotals({ countryId, city: scope.city }, enabled);
  const pendingQuery = useCommunityPendingRequests(
    { countryId, city: scope.city, limit: PAGE_SIZE, offset: view === 'pending' ? offset : 0 },
    enabled,
  );
  const ledgerQuery = useCommunityContributions(
    {
      countryId,
      city: scope.city,
      status: statusFilter,
      limit: PAGE_SIZE,
      offset: view === 'ledger' ? offset : 0,
    },
    enabled,
  );

  const review = useReviewParticipation();
  const voidMutation = useVoidContribution();

  const pendingRows = pendingQuery.data ?? [];
  const ledgerRows = ledgerQuery.data ?? [];
  const totals = totalsQuery.data;

  if (!enabled) return <UiEmptyState icon={<Coins size={26} />} title={t('cmSelectCountry')} />;

  const decide = async (registrationId: string, decision: 'approve' | 'reject', note?: string) => {
    try {
      await review.mutateAsync({ registrationId, decision, note: note || null });
      addToast(decision === 'approve' ? t('cmContribApproved') : t('cmContribRejected'), 'success');
      setReviewing(null);
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  const doVoid = async (contributionId: string, reason: string) => {
    try {
      await voidMutation.mutateAsync({ contributionId, reason });
      addToast(t('cmContribVoided'), 'success');
      setVoiding(null);
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  const declared = (row: { declared_amount: number | null; currency: string | null }) =>
    row.declared_amount !== null && row.currency ? formatMoney(row.declared_amount, row.currency, language) : '—';

  return (
    <div className="ui-list-page">
      {/* Headline figures. Money is per currency; the counts are separate rows
          so an amount and a headcount are never confused for each other. */}
      <SectionCard title={t('cmTabContributions')}>
        {totalsQuery.isLoading ? (
          <RowsSkeleton rows={3} />
        ) : (
          <>
            <FactRows
              rows={[
                { label: t('cmContribTotal'), value: totalsText(totals?.totals ?? [], language) },
                { label: t('cmContribContributors'), value: totals?.contributors ?? 0 },
                { label: t('cmContribPending'), value: totals?.pending_requests ?? 0 },
              ]}
            />
            <p className="ui-row-desc px-4 pb-3">{t('cmContribCurrencyHint')}</p>
          </>
        )}
      </SectionCard>

      <SectionCard
        title={view === 'pending' ? t('cmContribRequests') : t('cmContribLedger')}
        toolbar={
          <div className="flex flex-col gap-2">
            <div className="ui-chips">
            <button
              type="button"
              onClick={() => { setView('pending'); setOffset(0); }}
              className={filterToggleClassName(view === 'pending')}
            >
              {t('cmContribRequests')}
              {!!totals?.pending_requests && ` (${totals.pending_requests})`}
            </button>
            <button
              type="button"
              onClick={() => { setView('ledger'); setOffset(0); }}
              className={filterToggleClassName(view === 'ledger')}
            >
              {t('cmContribLedger')}
            </button>
            </div>
            {view === 'ledger' && (
              <div className="ui-chips">
                {(['confirmed', 'voided', 'all'] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => { setStatusFilter(value); setOffset(0); }}
                    className={filterToggleClassName(statusFilter === value)}
                  >
                    {value === 'confirmed' ? t('cmContribConfirmed')
                      : value === 'voided' ? t('cmContribVoidedLabel') : t('all')}
                  </button>
                ))}
              </div>
            )}
          </div>
        }
      >
        {view === 'pending' ? (
          pendingQuery.isLoading ? (
            <RowsSkeleton rows={4} />
          ) : pendingQuery.error ? (
            <EmptyState message={t('cmForbidden')} />
          ) : pendingRows.length === 0 ? (
            <EmptyState message={t('cmContribNoRequests')} />
          ) : (
            <>
              {pendingRows.map((row) => (
                <ListRow
                  key={row.registration_id}
                  lead={<PersonLead url={row.avatar_url} />}
                  title={<Link to={`/profile/${row.user_id}`} className="text-inherit">{displayName(row)}</Link>}
                  hints={[
                    <Link key="event" to={`/eventos/${row.event_id}`} className="text-inherit">{row.event_title} · {row.event_city}</Link>,
                    formatDateTime(row.requested_at, language),
                  ]}
                  trailing={<span className="ui-list-value">{declared(row)}</span>}
                  actions={canManage ? (
                    <>
                      <Link
                        to={`/messages?type=user&id=${row.user_id}`}
                        className="ui-pill"
                        aria-label={`${t('messages')}: ${displayName(row)}`}
                      >
                        {t('messages')}
                      </Link>
                      <button
                        type="button"
                        disabled={review.isPending}
                        onClick={() => decide(row.registration_id, 'approve')}
                        className={primaryButtonClass}
                      >
                        {t('cmContribApprove')}
                      </button>
                      <button
                        type="button"
                        disabled={review.isPending}
                        onClick={() => setReviewing({ id: row.registration_id, name: displayName(row), amount: declared(row) })}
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
                total={pendingRows[0]?.total_count ?? 0}
                onChange={setOffset}
                labels={{
                  previous: t('cmPrevious'),
                  next: t('cmNext'),
                  range: (from, to, n) => `${from}–${to} / ${n}`,
                }}
              />
            </>
          )
        ) : ledgerQuery.isLoading ? (
          <RowsSkeleton rows={4} />
        ) : ledgerQuery.error ? (
          <EmptyState message={t('cmForbidden')} />
        ) : ledgerRows.length === 0 ? (
          <EmptyState message={t('cmContribNoRecords')} />
        ) : (
          <>
            {ledgerRows.map((row) => (
              <ListRow
                key={row.contribution_id}
                lead={<PersonLead url={row.avatar_url} />}
                title={<Link to={`/profile/${row.user_id}`} className="text-inherit">{displayName(row)}</Link>}
                hints={[
                  <Link key="event" to={`/eventos/${row.event_id}`} className="text-inherit">{row.event_title} · {formatDate(row.event_date, language)}</Link>,
                  `${row.confirmed_by_name || '—'} · ${formatDateTime(row.confirmed_at, language)}`,
                  row.status === 'voided' && row.void_reason,
                ]}
                badges={
                  <Badge tone={row.status === 'confirmed' ? 'accent' : 'danger'}>
                    {row.status === 'confirmed' ? t('cmContribConfirmed') : t('cmContribVoidedLabel')}
                  </Badge>
                }
                trailing={
                  <span className={row.status === 'voided' ? 'ui-list-value line-through' : 'ui-list-value'}>
                    {formatMoney(row.amount, row.currency, language)}
                  </span>
                }
                actions={canManage && row.status === 'confirmed' ? (
                  <button
                    type="button"
                    onClick={() => setVoiding({ id: row.contribution_id, name: displayName(row), amount: formatMoney(row.amount, row.currency, language) })}
                    className={secondaryButtonClass}
                  >
                    {t('cmContribVoid')}
                  </button>
                ) : undefined}
                muted={row.status === 'voided'}
              />
            ))}
            <Pagination
              offset={offset}
              limit={PAGE_SIZE}
              total={ledgerRows[0]?.total_count ?? 0}
              onChange={setOffset}
              labels={{
                previous: t('cmPrevious'),
                next: t('cmNext'),
                range: (from, to, n) => `${from}–${to} / ${n}`,
              }}
            />
          </>
        )}
      </SectionCard>

      {reviewing && (
        <ReasonModal
          title={t('cmContribReject')}
          description={`${reviewing.name} · ${reviewing.amount}`}
          label={t('cmContribRejectNote')}
          confirmLabel={t('cmContribReject')}
          required={false}
          busy={review.isPending}
          onCancel={() => setReviewing(null)}
          onConfirm={(note) => decide(reviewing.id, 'reject', note)}
        />
      )}

      {voiding && (
        <ReasonModal
          title={t('cmContribVoid')}
          description={`${voiding.name} · ${voiding.amount}`}
          label={t('cmContribVoidReason')}
          hint={t('cmContribVoidHint')}
          confirmLabel={t('cmContribVoid')}
          required
          busy={voidMutation.isPending}
          onCancel={() => setVoiding(null)}
          onConfirm={(reason) => doVoid(voiding.id, reason)}
        />
      )}
    </div>
  );
}

export function ReasonModal({
  title, description, label, hint, confirmLabel, required, busy, onCancel, onConfirm,
}: {
  title: string;
  description: string;
  label: string;
  hint?: string;
  confirmLabel: string;
  required: boolean;
  busy: boolean;
  onCancel: () => void;
  onConfirm: (value: string) => void;
}) {
  const { t } = useLanguage();
  const [value, setValue] = useState('');

  return (
    <CommunityModal
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button type="button" onClick={onCancel} className={secondaryButtonClass}>
            {t('cancel')}
          </button>
          <button
            type="button"
            disabled={busy || (required && !value.trim())}
            onClick={() => onConfirm(value.trim())}
            className={primaryButtonClass}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="ui-row-title mb-3">{description}</p>
      <section className="ui-card">
        <UiField label={label}>
          <textarea rows={3} maxLength={500} value={value} onChange={(e) => setValue(e.target.value)} />
        </UiField>
        {hint && <p className="ui-row-desc px-4 pb-3">{hint}</p>}
      </section>
    </CommunityModal>
  );
}
