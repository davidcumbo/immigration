import React, { useMemo, useState } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { CommunityModal } from './CommunityModal';
import { useContributeToHelpRequest } from '../../hooks/queries/useCommunityManagement';
import { errorMessage, fieldClass, primaryButtonClass, secondaryButtonClass } from './CommunityShared';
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
    <CommunityModal title={t('cmHelpContributeTitle')} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        {remaining !== null && remaining > 0 && (
          <p className="text-xs font-bold text-muted-foreground">
            {t('cmHelpRemaining')}: {formatMoney(remaining, currency, language)}
          </p>
        )}
        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-muted-foreground">
            {t('cmHelpContributeAmount')} ({currency})
          </label>
          <input
            type="number"
            min={0}
            step="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={fieldClass}
            autoFocus
          />
        </div>
        <p className="text-[11px] font-semibold normal-case text-muted-foreground/70">
          {t('cmHelpContributeHint')}
        </p>
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className={secondaryButtonClass}>{t('cancel')}</button>
          <button
            type="button"
            disabled={!canSubmit || contribute.isPending}
            onClick={handleSubmit}
            className={primaryButtonClass}
          >
            {t('cmHelpContributeSubmit')}
          </button>
        </div>
      </div>
    </CommunityModal>
  );
}
