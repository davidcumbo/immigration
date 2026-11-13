import { useEffect, useId, useRef, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '../lib/LanguageContext';
import {
  dataSaverOfferDismissed, dataSaverOn, dismissDataSaverOffer, readNetworkSnapshot,
  setDataSaver, shouldOfferDataSaver, subscribeDataUsage, autoDataManage,
} from '../lib/dataUsage';
import { Switch } from './ui/Switch';

function offerOpen(): boolean {
  return shouldOfferDataSaver(readNetworkSnapshot(), dataSaverOn(), dataSaverOfferDismissed(), autoDataManage());
}

/**
 * Suggests the existing "use less mobile data" switch when the link is 2G, 3G, or a slow 4G.
 * The network name is never written into the page. Turning the switch on is the only way the
 * suggestion changes the account; closing it stores one fixed word for this visit.
 */
export function DataSaverOffer() {
  const { t } = useLanguage();
  const open = useSyncExternalStore(subscribeDataUsage, offerOpen, () => false);
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    panelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismissDataSaverOffer();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center p-4 sm:items-center">
      <button
        type="button"
        className="absolute inset-0 bg-black/70"
        aria-label={t('dataUsageOfferLater')}
        onClick={() => dismissDataSaverOffer()}
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="ui-card ui-card--padded ui-liquid-dialog relative w-full max-w-sm outline-none"
      >
        <h2 id={titleId} className="text-base font-bold text-foreground">{t('dataUsageOfferTitle')}</h2>
        <p className="mt-2 text-sm font-semibold leading-relaxed text-muted-foreground">{t('dataUsageOfferBody')}</p>
        <div className="mt-4 flex items-center justify-between gap-4">
          <span className="text-sm font-bold text-foreground">{t('dataUsageLess')}</span>
          <Switch
            checked={false}
            label={t('dataUsageLess')}
            onChange={(next) => { if (next === true) setDataSaver(true); }}
          />
        </div>
        <button
          type="button"
          onClick={() => dismissDataSaverOffer()}
          className="mt-4 w-full text-sm font-semibold text-muted-foreground"
        >
          {t('dataUsageOfferLater')}
        </button>
      </div>
    </div>,
    document.body,
  );
}
