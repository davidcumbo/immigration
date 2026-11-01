import { useState } from 'react';
import { CheckCircle2, CircleSlash, Clock, XCircle, type LucideIcon } from 'lucide-react';
import { cancelManualDeposit, type ManualDepositRow, type ManualDepositStatus } from '../api';
import { formatDate, formatMoney } from '../format';
import { useAdsT } from '../i18n';
import { Card, ErrorNote } from '../ui';

const STATUS_ICON: Record<ManualDepositStatus, LucideIcon> = { PENDING: Clock, CONFIRMED: CheckCircle2, REJECTED: XCircle, CANCELLED: CircleSlash };

/** Icon plus word, like StatusBadge: the meaning never rests on colour, and nothing here is red. */
function StatusChip({ status }: { status: ManualDepositStatus }) {
  const { t } = useAdsT();
  const Icon = STATUS_ICON[status];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${status === 'CONFIRMED' ? 'border-ads-border-strong text-ads-text' : 'border-ads-border text-ads-muted'}`}>
      <Icon className="h-3 w-3" aria-hidden="true" />{t(`billing.manual.status.${status}`)}
    </span>
  );
}

/**
 * The advertiser's bank-transfer requests, newest first. The Billing page loads them and hands them
 * over; when there are none (the switch has never been on, or the list could not be read) the card
 * renders nothing at all, so the page keeps today's look instead of showing an error for a feature
 * the advertiser was never offered.
 */
export function ManualDepositList({ rows, canCancel, onChanged }: { rows: readonly ManualDepositRow[]; canCancel: boolean; onChanged(): void }) {
  const { t } = useAdsT();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!rows.length) return null;

  async function cancel(depositId: string) {
    if (busyId) return;
    setBusyId(depositId);
    setError(null);
    try {
      await cancelManualDeposit(depositId);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.actionFailed'));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Card className="mt-4" flush title={t('billing.manual.title')}>
      <div className="overflow-x-auto">
        <table className="ads-table">
          <caption className="sr-only">{t('billing.manual.caption')}</caption>
          <thead><tr><th>{t('col.date')}</th><th>{t('col.reference')}</th><th className="num">{t('col.amount')}</th><th>{t('col.status')}</th><th><span className="sr-only">{t('billing.manual.actions')}</span></th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="whitespace-nowrap">{formatDate(row.created_at, true)}</td>
                <td className="select-all font-mono text-xs">{row.reference}</td>
                <td className="num">{formatMoney(row.amount_cents, row.currency)}</td>
                <td><StatusChip status={row.status} /></td>
                <td className="text-right">
                  {canCancel && row.status === 'PENDING' && (
                    <button type="button" className="ads-btn" disabled={busyId !== null} aria-busy={busyId === row.id} onClick={() => cancel(row.id)}>{t('billing.manual.cancel')}</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error && <div className="px-5 pb-4"><ErrorNote message={error} /></div>}
    </Card>
  );
}
