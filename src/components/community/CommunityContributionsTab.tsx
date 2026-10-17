import React, { useState } from 'react';
import { Coins, Check, X, Ban, Clock, MessageCircle } from 'lucide-react';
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
import { Skeleton } from '../ui/Skeleton';
import { CommunityModal } from './CommunityModal';
import type { CommunityTabProps } from './types';
import type { ContributionCurrencyTotal } from '../../lib/communityClient';
import { formatMoney } from '../../lib/money';
import {
  Badge, EmptyState, MobileList, Pagination, ResponsiveTable, SectionCard, StatCard,
  StatCardSkeleton, displayName, errorMessage, fieldClass, formatDate,
  formatDateTime, primaryButtonClass, secondaryButtonClass,
} from './CommunityShared';

const PAGE_SIZE = 25;
const compactPrimaryActionClass =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-sm border border-accent ' +
  'bg-cta px-3 py-2 text-xs font-bold text-cta-foreground transition-colors hover:bg-cta-hover ' +
  'disabled:pointer-events-none disabled:opacity-40';
const compactSecondaryActionClass =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-sm border border-border ' +
  'bg-surface-2 px-3 py-2 text-xs font-bold text-foreground transition-colors hover:border-accent hover:text-accent ' +
  'disabled:pointer-events-none disabled:opacity-40';

function TotalsRow({ totals, locale }: { totals: ContributionCurrencyTotal[]; locale?: string }) {
  const { t } = useLanguage();
  if (totals.length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1">
      {totals.map((row) => (
        <span key={row.currency} title={t('cmContribCurrencyHint')}>
          {formatMoney(row.total, row.currency, locale)}
        </span>
      ))}
    </span>
  );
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

  if (!enabled) return <EmptyState message={t('cmSelectCountry')} />;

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

  return (
    <div className="space-y-6">
      {/* Headline figures. Money is per currency; the counts are separate stats
          so an amount and a headcount are never confused for each other. */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {totalsQuery.isLoading ? (
          <>
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
          </>
        ) : (
          <>
            <StatCard
              label={t('cmContribTotal')}
              value={
                <span className="text-2xl">
                  <TotalsRow totals={totals?.totals ?? []} locale={language} />
                </span>
              }
              hint={t('cmContribCurrencyHint')}
            />
            <StatCard label={t('cmContribContributors')} value={totals?.contributors ?? 0} />
            <StatCard label={t('cmContribPending')} value={totals?.pending_requests ?? 0} />
          </>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => { setView('pending'); setOffset(0); }}
          className={filterToggleClassName(view === 'pending')}
        >
          <Clock size={12} className="mr-1 inline" />
          {t('cmContribRequests')}
          {!!totals?.pending_requests && ` (${totals.pending_requests})`}
        </button>
        <button
          type="button"
          onClick={() => { setView('ledger'); setOffset(0); }}
          className={filterToggleClassName(view === 'ledger')}
        >
          <Coins size={12} className="mr-1 inline" />
          {t('cmContribLedger')}
        </button>
      </div>

      {view === 'pending' ? (
        <SectionCard
          title={t('cmContribRequests')}
          icon={<Clock size={16} className="text-accent shrink-0" />}
        >
          {pendingQuery.isLoading ? (
            <div className="p-4 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : pendingQuery.error ? (
            <EmptyState message={t('cmForbidden')} />
          ) : pendingRows.length === 0 ? (
            <EmptyState message={t('cmContribNoRequests')} />
          ) : (
            <>
              <ResponsiveTable
                head={
                  <>
                    <th className="px-6 py-3">{t('cmMember')}</th>
                    <th className="px-6 py-3">{t('cmTabEvents')}</th>
                    <th className="px-6 py-3">{t('city')}</th>
                    <th className="px-6 py-3">{t('cmContribRequestedAt')}</th>
                    <th className="px-6 py-3 text-right">{t('cmContribDeclared')}</th>
                    <th className="px-6 py-3 text-right">&nbsp;</th>
                  </>
                }
              >
                {pendingRows.map((row) => (
                  <tr key={row.registration_id}>
                    <td className="px-6 py-4 text-sm font-semibold text-foreground">
                      <Link to={`/profile/${row.user_id}`} className="hover:text-accent transition-colors">
                        {displayName(row)}
                      </Link>
                    </td>
                    <td className="px-6 py-4 text-sm font-semibold text-muted-foreground">
                      <Link to={`/eventos/${row.event_id}`} className="hover:text-accent transition-colors">
                        {row.event_title}
                      </Link>
                    </td>
                    <td className="px-6 py-4 text-sm font-semibold text-muted-foreground">{row.event_city}</td>
                    <td className="px-6 py-4 text-xs font-bold text-muted-foreground">
                      {formatDateTime(row.requested_at, language)}
                    </td>
                    <td className="px-6 py-4 text-sm font-semibold text-accent text-right whitespace-nowrap">
                      {row.declared_amount !== null && row.currency
                        ? formatMoney(row.declared_amount, row.currency, language)
                        : '—'}
                    </td>
                    <td className="px-6 py-4 text-right">
                      {canManage ? (
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <Link
                            to={`/messages?type=user&id=${row.user_id}`}
                            className={compactSecondaryActionClass}
                            aria-label={`${t('messages')}: ${displayName(row)}`}
                          >
                            <MessageCircle size={13} /> {t('messages')}
                          </Link>
                          <button
                            type="button"
                            disabled={review.isPending}
                            onClick={() => decide(row.registration_id, 'approve')}
                            className={compactPrimaryActionClass}
                          >
                            <Check size={13} /> {t('cmContribApprove')}
                          </button>
                          <button
                            type="button"
                            disabled={review.isPending}
                            onClick={() => setReviewing({
                              id: row.registration_id,
                              name: displayName(row),
                              amount: row.declared_amount !== null && row.currency
                                ? formatMoney(row.declared_amount, row.currency, language) : '—',
                            })}
                            className={compactSecondaryActionClass}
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
                {pendingRows.map((row) => (
                  <div key={row.registration_id} className="p-4 space-y-2">
                    <p className="text-sm font-semibold text-foreground truncate">{displayName(row)}</p>
                    <p className="text-xs font-bold text-muted-foreground">
                      {row.event_title} · {row.event_city}
                    </p>
                    <Badge tone="accent">
                      {row.declared_amount !== null && row.currency
                        ? formatMoney(row.declared_amount, row.currency, language)
                        : '—'}
                    </Badge>
                    {canManage && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <Link
                          to={`/messages?type=user&id=${row.user_id}`}
                          className={compactSecondaryActionClass}
                          aria-label={`${t('messages')}: ${displayName(row)}`}
                        >
                          <MessageCircle size={13} /> {t('messages')}
                        </Link>
                        <button
                          type="button"
                          disabled={review.isPending}
                          onClick={() => decide(row.registration_id, 'approve')}
                          className={compactPrimaryActionClass}
                        >
                          <Check size={13} /> {t('cmContribApprove')}
                        </button>
                        <button
                          type="button"
                          disabled={review.isPending}
                          onClick={() => setReviewing({
                            id: row.registration_id,
                            name: displayName(row),
                            amount: row.declared_amount !== null && row.currency
                              ? formatMoney(row.declared_amount, row.currency, language) : '—',
                          })}
                          className={compactSecondaryActionClass}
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
                total={pendingRows[0]?.total_count ?? 0}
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
      ) : (
        <SectionCard
          title={t('cmContribLedger')}
          icon={<Coins size={16} className="text-accent shrink-0" />}
          right={
            <div className="flex flex-wrap gap-2">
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
          }
        >
          {ledgerQuery.isLoading ? (
            <div className="p-4 space-y-3">
              {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : ledgerQuery.error ? (
            <EmptyState message={t('cmForbidden')} />
          ) : ledgerRows.length === 0 ? (
            <EmptyState message={t('cmContribNoRecords')} />
          ) : (
            <>
              <ResponsiveTable
                head={
                  <>
                    <th className="px-6 py-3">{t('cmMember')}</th>
                    <th className="px-6 py-3">{t('cmTabEvents')}</th>
                    <th className="px-6 py-3">{t('date') || t('cmPeriod')}</th>
                    <th className="px-6 py-3">{t('cmContribConfirmedBy')}</th>
                    <th className="px-6 py-3">{t('status')}</th>
                    <th className="px-6 py-3 text-right">{t('cmContribAmount')}</th>
                    <th className="px-6 py-3 text-right">&nbsp;</th>
                  </>
                }
              >
                {ledgerRows.map((row) => (
                  <tr key={row.contribution_id} className={row.status === 'voided' ? 'opacity-60' : undefined}>
                    <td className="px-6 py-4 text-sm font-semibold text-foreground">
                      <Link to={`/profile/${row.user_id}`} className="hover:text-accent transition-colors">
                        {displayName(row)}
                      </Link>
                    </td>
                    <td className="px-6 py-4 text-sm font-semibold text-muted-foreground">
                      <Link to={`/eventos/${row.event_id}`} className="hover:text-accent transition-colors">
                        {row.event_title}
                      </Link>
                    </td>
                    <td className="px-6 py-4 text-xs font-bold text-muted-foreground">
                      {formatDate(row.event_date, language)}
                    </td>
                    <td className="px-6 py-4 text-sm font-semibold text-muted-foreground">
                      {row.confirmed_by_name || '—'}
                      <span className="block text-xs font-bold text-muted-foreground/70">
                        {formatDateTime(row.confirmed_at, language)}
                      </span>
                    </td>
                    <td className="px-6 py-4">
                      {row.status === 'confirmed' ? (
                        <Badge tone="accent"><Check size={11} /> {t('cmContribConfirmed')}</Badge>
                      ) : (
                        <Badge tone="danger">
                          <Ban size={11} /> {t('cmContribVoidedLabel')}
                        </Badge>
                      )}
                    </td>
                    <td className={`px-6 py-4 text-sm font-semibold text-right whitespace-nowrap ${
                      row.status === 'voided' ? 'line-through text-muted-foreground' : 'text-foreground'
                    }`}>
                      {formatMoney(row.amount, row.currency, language)}
                    </td>
                    <td className="px-6 py-4 text-right">
                      {canManage && row.status === 'confirmed' && (
                        <button
                          type="button"
                          onClick={() => setVoiding({
                            id: row.contribution_id,
                            name: displayName(row),
                            amount: formatMoney(row.amount, row.currency, language),
                          })}
                          className={secondaryButtonClass}
                        >
                          <Ban size={12} /> {t('cmContribVoid')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </ResponsiveTable>

              <MobileList>
                {ledgerRows.map((row) => (
                  <div key={row.contribution_id} className="p-4 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-semibold text-foreground truncate">{displayName(row)}</p>
                      <span className={`text-sm font-semibold whitespace-nowrap ${
                        row.status === 'voided' ? 'line-through text-muted-foreground' : 'text-foreground'
                      }`}>
                        {formatMoney(row.amount, row.currency, language)}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-muted-foreground">
                      {row.event_title} · {formatDate(row.event_date, language)}
                    </p>
                    {row.status === 'voided' && row.void_reason && (
                      <p className="text-xs font-bold text-muted-foreground">{row.void_reason}</p>
                    )}
                    {canManage && row.status === 'confirmed' && (
                      <button
                        type="button"
                        onClick={() => setVoiding({
                          id: row.contribution_id,
                          name: displayName(row),
                          amount: formatMoney(row.amount, row.currency, language),
                        })}
                        className={secondaryButtonClass}
                      >
                        <Ban size={12} /> {t('cmContribVoid')}
                      </button>
                    )}
                  </div>
                ))}
              </MobileList>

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
      )}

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
    <CommunityModal title={title} onClose={onCancel}>
      <div className="space-y-4">
        <p className="text-sm font-semibold text-muted-foreground">{description}</p>
        {hint && <p className="text-xs font-bold text-muted-foreground">{hint}</p>}
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-muted-foreground block">{label}</label>
          <textarea
            rows={3}
            maxLength={500}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className={`${fieldClass} resize-none`}
          />
        </div>
        <div className="flex gap-2 justify-end">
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
        </div>
      </div>
    </CommunityModal>
  );
}
