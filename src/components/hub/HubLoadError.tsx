import { AlertCircle } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import '../../dashboard/hub-agenda.css';

/**
 * A list or a page of the Hub that could not be read: the reason in red (the owner's rule for every
 * failure, never a fill) announced as an alert, and the way to ask again.
 */
export function HubLoadError({ onRetry }: { onRetry: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="hubd-failure">
      <AlertCircle className="h-4 w-4 shrink-0 text-error" aria-hidden="true" />
      <p role="alert" className="text-error text-sm font-semibold">{t('hubLoadError')}</p>
      <button type="button" className="dash-btn" onClick={onRetry}>{t('retry')}</button>
    </div>
  );
}
