import React, { useMemo, useState } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { CommunityModal } from './CommunityModal';
import { useContributeToHelpRequest } from '../../hooks/queries/useCommunityManagement';
import { UiField } from '../ui/Surface';
import { errorMessage, primaryButtonClass, secondaryButtonClass } from './CommunityShared';
import { formatMoney } from '../../lib/money';

/**
 * The amount entered here is informational only until the server accepts it —
 * the RPC independently validates range/currency and computes the 40/60 split
 * at confirmation time. idempotencyKey is generated ONCE per modal open and
 * reused across retries of the same submit attempt, so a double-click or a
 * lost response can never create a second pending contribution.
 */
export function CommunityHelpContributeModal({
  requestId, title, currency, remaining, onClose, onContributed,
}: {
  requestId: string;
  title: string;
  currency: string;
  remaining: number | null;
  onClose: () => void;
  onContributed: () => void;
}) {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const [amount, setAmount] = useState('');
  const idempotencyKey = useMemo(() => crypto.randomUUID(), []);
  const contribute = useContributeToHelpRequest();

  const parsed = parseFloat(amount);
  const canSubmit = parsed > 0;

  const handleSubmit = async () => {
    try {
      await contribute.mutateAsync({ requestId, amount: parsed, idempotencyKey });
      addToast(t('cmHelpContributionSent'), 'success');
      onContributed();
      onClose();
    } catch (err) {
      addToast(errorMessage(err, t), 'error');
    }
  };

  return (
    <CommunityModal
      title={t('cmHelpContributeTitle')}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={secondaryButtonClass}>{t('cancel')}</button>
          <button
            type="button"
            disabled={!canSubmit || contribute.isPending}
            onClick={handleSubmit}
            className={primaryButtonClass}
          >
            {t('cmHelpContributeSubmit')}
          </button>
        </>
      }
    >
      <p className="ui-row-title mb-3">{title}</p>
      <section className="ui-card">
        {remaining !== null && remaining > 0 && (
          <div className="ui-row">
            <p className="ui-row-title">{t('cmHelpRemaining')}</p>
            <span className="ui-list-value">{formatMoney(remaining, currency, language)}</span>
          </div>
        )}
        <UiField label={`${t('cmHelpContributeAmount')} (${currency})`}>
          <input
            type="number"
            min={0}
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            autoFocus
          />
        </UiField>
        <p className="ui-row-desc px-4 pb-3">{t('cmHelpContributeHint')}</p>
      </section>
    </CommunityModal>
  );
}
