import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence } from 'motion/react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Check, Loader2 } from 'lucide-react';
import { Modal } from '../ui/Modal';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { setAdUnitHidden, setAdvertiserHidden } from '../../lib/ads/readerState';
import {
  AD_REPORT_DETAILS_MAX,
  AD_REPORT_REASONS,
  reportAdUnit,
  reportDetailsLength,
  type AdReportReason,
} from '../../lib/ads/report';
import type { AdSlotChoice } from '../../lib/ads/types';
import { adAudienceLines, adReasonText } from './adCopy';

/**
 * The menu every ad carries ("…"): why am I seeing this, hide this ad, hide this advertiser,
 * report. Required on every ad by the DSA (art. 26: the advertiser and the main targeting
 * parameters, directly from the ad; art. 16: a way to report illegal content), and the same
 * controls Meta and TikTok give. A surface that places ads by what is being talked about (Panfilo)
 * also offers "not relevant" (`onNotRelevant`); everywhere else the menu is exactly the above.
 *
 * The shared Modal, portalled to <body> with the presence boundary inside the portal — the same
 * construction as the Guardados dialogs — so it opens above the feed, the Shorts viewer and the
 * Stories viewer alike, and is never flattened by the no-card-in-card rule.
 */

/** Above the Shorts viewer (z-[120]–[140]) and the Stories viewer, below the toasts (z-[200]). */
export const AD_DIALOG_LAYER = 'z-[170]';

type View = 'options' | 'why' | 'report' | null;

function AdDialog({
  open,
  title,
  onClose,
  children,
  footer,
  flush,
}: {
  open: boolean;
  title: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  flush?: boolean;
}) {
  return createPortal(
    <AnimatePresence>
      {open && (
        <Modal title={title} onClose={onClose} footer={footer} flush={flush} layer={AD_DIALOG_LAYER}>
          {children}
        </Modal>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function AdMenu({
  choice,
  viewerId,
  open,
  initialView = 'options',
  onClose,
  onNotRelevant,
}: {
  choice: AdSlotChoice;
  viewerId: string | null;
  open: boolean;
  /** Straight to the explanation (e.g. a "Why this ad?" link) instead of the menu. */
  initialView?: Exclude<View, null>;
  onClose: () => void;
  /** Offers "not relevant": the surface hides the ad and learns from it (panfiloAds.ts). */
  onNotRelevant?: (choice: AdSlotChoice) => void;
}) {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const [view, setView] = useState<View>(null);
  const [reason, setReason] = useState<AdReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const { unit } = choice;

  useEffect(() => {
    if (open) {
      setView(initialView);
      setReason(null);
      setDetails('');
    } else {
      setView(null);
    }
  }, [open, initialView]);

  const close = () => {
    setView(null);
    onClose();
  };

  const hideAd = () => {
    if (!viewerId) return;
    setAdUnitHidden(viewerId, unit.id, true);
    addToast(t('adsHiddenToast'), 'success');
    close();
  };

  const hideAdvertiser = () => {
    if (!viewerId || !unit.advertiser.id) return;
    setAdvertiserHidden(viewerId, unit.advertiser.id, true);
    addToast(t('adsAdvertiserHiddenToast').replace('{name}', unit.advertiser.name), 'success');
    close();
  };

  const notRelevant = () => {
    if (!viewerId || !onNotRelevant) return;
    onNotRelevant(choice);
    addToast(t('adsNotRelevantToast'), 'success');
    close();
  };

  const detailsLength = reportDetailsLength(details);
  const detailsTooLong = detailsLength > AD_REPORT_DETAILS_MAX;

  const submitReport = async () => {
    if (!reason || sending || detailsTooLong) return;
    setSending(true);
    const outcome = await reportAdUnit(unit.id, reason, details);
    setSending(false);
    if (outcome === 'sent') {
      // A reported ad is also hidden for the reporter, as on every major network.
      if (viewerId) setAdUnitHidden(viewerId, unit.id, true);
      addToast(t('adsReportSent'), 'success');
      close();
      return;
    }
    const messageKey = {
      limit: 'adsReportLimit',
      unavailable: 'adsReportUnavailable',
      tooLong: 'adsReportDetailsTooLong',
      failed: 'adsReportFailed',
    }[outcome];
    addToast(t(messageKey), 'error');
  };

  return (
    <>
      <AdDialog open={view === 'options'} title={t('adsMenuTitle')} onClose={close} flush>
        {/* Rows, not boxes: the sheet is the only frame, one hairline between actions. */}
        <div className="divide-y divide-border pb-[env(safe-area-inset-bottom)]">
          <button type="button" onClick={() => setView('why')} className="ui-row w-full text-left transition-colors hover:bg-surface-2">
            <span className="ui-row-title">{t('adsWhyTitle')}</span>
          </button>
          {onNotRelevant && (
            <button type="button" onClick={notRelevant} disabled={!viewerId} className="ui-row w-full text-left transition-colors hover:bg-surface-2 disabled:opacity-50">
              <span className="ui-row-title">{t('adsNotRelevant')}</span>
            </button>
          )}
          <button type="button" onClick={hideAd} disabled={!viewerId} className="ui-row w-full text-left transition-colors hover:bg-surface-2 disabled:opacity-50">
            <span className="ui-row-title">{t('adsHide')}</span>
          </button>
          {unit.advertiser.id && (
            <button type="button" onClick={hideAdvertiser} disabled={!viewerId} className="ui-row w-full text-left transition-colors hover:bg-surface-2 disabled:opacity-50">
              <span className="ui-row-title min-w-0 truncate">{t('adsHideAdvertiser').replace('{name}', unit.advertiser.name)}</span>
            </button>
          )}
          <button type="button" onClick={() => setView('report')} className="ui-row w-full text-left transition-colors hover:bg-surface-2">
            <span className="ui-row-title">{t('adsReport')}</span>
          </button>
        </div>
      </AdDialog>

      <AdDialog
        open={view === 'why'}
        title={t('adsWhyTitle')}
        onClose={close}
        footer={
          <>
            <button type="button" onClick={hideAd} disabled={!viewerId} className="ui-pill ui-pill--keep-label flex-1 sm:flex-none">
              {t('adsHide')}
            </button>
            <button type="button" onClick={close} className="ui-pill ui-pill--primary ui-pill--keep-label flex-1 sm:flex-none">
              {t('adsWhyDone')}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <p className="ui-row-title flex min-w-0 items-center gap-1.5">
              <span className="truncate">{unit.advertiser.name}</span>
              {unit.advertiser.verified && <BadgeCheck size={16} className="shrink-0 text-accent" aria-hidden="true" />}
            </p>
            <p className="ui-row-desc">
              {unit.advertiser.verified ? t('adsWhyVerified') : t('adsWhyAdvertiser')}
            </p>
          </div>
          {/* Why YOU — only when this ad was chosen for the reader here (a slot); an ad opened
              from a shared link has no slot, and nothing is invented for it. */}
          {choice.reasons.length > 0 && (
            <div>
              <p className="ui-row-title">{t('adsWhyReasonsTitle')}</p>
              <ul className="mt-1.5 space-y-1">
                {choice.reasons.map((item, index) => (
                  <li key={`${item.kind}-${index}`} className="ui-row-desc flex gap-2">
                    <span aria-hidden="true">•</span>
                    <span>{adReasonText(t, item, language)}</span>
                  </li>
                ))}
              </ul>
              {choice.reasons.some((item) => item.kind === 'destination') && (
                <p className="ui-row-desc mt-2">
                  <Link to="/my-journey" onClick={close} className="font-semibold text-accent hover:underline">
                    {t('adsWhyChangeDestination')}
                  </Link>
                </p>
              )}
            </div>
          )}
          {/* Who the advertiser asked for — always disclosed, always accurate. */}
          <div>
            <p className="ui-row-title">{t('adsAudienceTitle')}</p>
            <ul className="mt-1.5 space-y-1">
              {adAudienceLines(t, unit.targeting, language).map((line) => (
                <li key={line} className="ui-row-desc flex gap-2">
                  <span aria-hidden="true">•</span>
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
          <p className="ui-row-desc">{t('adsWhyPolicy')}</p>
          <p className="ui-row-desc">{t('adsWhyControls')}</p>
        </div>
      </AdDialog>

      <AdDialog
        open={view === 'report'}
        title={t('adsReportTitle')}
        onClose={() => !sending && close()}
        flush
        footer={
          <>
            <button type="button" onClick={close} disabled={sending} className="ui-pill ui-pill--keep-label flex-1 sm:flex-none">
              {t('cancel')}
            </button>
            <button
              type="button"
              onClick={submitReport}
              disabled={!reason || sending || detailsTooLong}
              className="ui-pill ui-pill--primary ui-pill--keep-label flex-1 sm:flex-none disabled:opacity-50"
            >
              {sending && <Loader2 size={16} className="animate-spin" />}
              {t('adsReportSubmit')}
            </button>
          </>
        }
      >
        <p className="ui-row-desc px-[14px] pb-3 pt-[14px]">{t('adsReportIntro')}</p>
        <div className="divide-y divide-border border-t border-border">
          {AD_REPORT_REASONS.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => setReason(code)}
              disabled={sending}
              aria-pressed={reason === code}
              className="ui-row w-full text-left transition-colors hover:bg-surface-2 disabled:opacity-50"
            >
              <span className="ui-row-title">{t(`adsReportReason_${code}`)}</span>
              {reason === code && <Check size={18} className="shrink-0 text-accent" aria-hidden="true" />}
            </button>
          ))}
        </div>
        {/* The same reason box the post report uses (`ui-input`), optional for every reason. */}
        <div className="border-t border-border p-[14px]">
          <textarea
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            placeholder={t('adsReportDetailsPlaceholder')}
            aria-label={t('adsReportDetails')}
            rows={3}
            disabled={sending}
            aria-invalid={detailsTooLong}
            className="ui-input"
          />
          <p className="mt-1.5 text-right text-xs font-medium text-muted-foreground" aria-live="polite">
            {detailsTooLong ? t('adsReportDetailsTooLong') : `${detailsLength}/${AD_REPORT_DETAILS_MAX}`}
          </p>
        </div>
      </AdDialog>
    </>
  );
}
