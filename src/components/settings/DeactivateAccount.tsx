/**
 * Settings › Deactivate account. Deactivating is not self-service: the member asks the support, who use the staff console. So this
 * screen either sends the member there or — for a specialist with confirmed services still to perform — says why it cannot be
 * asked yet (the owner's rule of 2026-11-06: the account waits for the last service; the staff's own deactivation is refused by the
 * database as well). Mounted only while the screen is open, which is the only time the hold is read.
 */
import { Trash2 } from 'lucide-react';
import { useAccountExitHold, isHeld } from '../../hooks/useAccountExitHold';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { UiCard } from '../ui/Surface';
import { ExitHoldNotice } from './ExitHoldNotice';
import './deleteAccount.css';

export function DeactivateAccountCard() {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const holdQuery = useAccountExitHold();
  const hold = isHeld(holdQuery.data) ? holdQuery.data : null;
  return (
    <UiCard padded>
      <p className="ui-row-desc mb-3">{t('permanentAccountAction')}</p>
      {hold && <ExitHoldNotice hold={hold} />}
      <button
        type="button"
        className="ui-pill ui-pill--danger"
        disabled={hold !== null}
        onClick={() => {
          if (confirm(t('confirmAccountDeactivation'))) {
            addToast(t('contactSupportToDeactivate'), 'info');
          }
        }}
      >
        <Trash2 size={16} />
        {t('deactivateAccount')}
      </button>
    </UiCard>
  );
}
