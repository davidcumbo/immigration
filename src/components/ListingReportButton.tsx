import { useState } from 'react';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { reportListing } from '../lib/listingReportClient';

export function ListingReportButton({
  targetType,
  targetId,
}: {
  targetType: 'product' | 'accommodation';
  targetId: string;
}) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const send = async (reason: 'paid_not_received' | 'suspicious') => {
    setBusy(true);
    const ok = await reportListing(targetType, targetId, reason);
    setBusy(false);
    setOpen(false);
    addToast(ok ? t('reportListingSent') : t('reportListingFailed'), ok ? 'success' : 'error');
  };

  return (
    <div className="space-y-2">
      <button type="button" className="ui-pill w-full justify-center" onClick={() => setOpen((value) => !value)}>
        {t('reportListing')}
      </button>
      {open ? (
        <div className="flex flex-col gap-2">
          <button type="button" className="ui-pill w-full justify-center" disabled={busy} onClick={() => void send('paid_not_received')}>
            {t('reportPaidNotReceived')}
          </button>
          <button type="button" className="ui-pill w-full justify-center" disabled={busy} onClick={() => void send('suspicious')}>
            {t(targetType === 'accommodation' ? 'reportReasonSuspiciousAccommodation' : 'reportReasonSuspiciousListing')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
