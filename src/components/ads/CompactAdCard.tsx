import React, { Suspense, lazy, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, MoreHorizontal } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { adDetailPath, adDetailState, prefetchAdDetail } from '../../lib/ads/adDetailNav';
import { trackAdOpen, useAdExposure } from '../../lib/ads/exposure';
import {
  isAdHidden,
  readHiddenAds,
  setAdUnitHidden,
  setAdvertiserHidden,
  useHiddenAdsVersion,
} from '../../lib/ads/readerState';
import type { AdSlotChoice } from '../../lib/ads/types';
import { adCtaLabel } from './adCopy';
import { AdShareButton } from './AdShareButton';
import { mediaSrc } from '../../lib/platform';

const AdMenu = lazy(() => import('./AdMenu').then((m) => ({ default: m.AdMenu })));

/**
 * The compact sponsored card, for surfaces where a full-bleed creative does not belong: the
 * sponsored result at the top of Search's results (placement SEARCH) and the sponsored partner
 * after a completed Panfilo answer (PANFILO_SPONSORED). It is built on Search's own result card
 * (ResultCard: border, padding, thumbnail, the type chip — which here says "Sponsored", or
 * `label`), so it sits among the answers while never passing for one: the chip, the advertiser's
 * name and the call to action say what it is.
 *
 * Tapping it opens the ad's HIMMIH page (`/publicidade/:id?p=…`), as on every surface. The "…" is a
 * sibling of the link, never inside it. Ad copy is third-party input: text only, never HTML.
 * `onNotRelevant` adds "not relevant" to the "…" (Panfilo only; AdMenu.tsx).
 */
export function CompactAdCard({ choice, viewerId, label, onNotRelevant }: {
  choice: AdSlotChoice;
  viewerId: string | null;
  label?: string;
  onNotRelevant?: (choice: AdSlotChoice) => void;
}) {
  const { t } = useLanguage();
  const { unit } = choice;
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuLoaded, setMenuLoaded] = useState(false);
  useHiddenAdsVersion();
  const hidden = isAdHidden(readHiddenAds(viewerId), unit);
  const exposureRef = useAdExposure<HTMLDivElement>(hidden ? null : choice, viewerId);

  if (hidden) {
    const undo = () => {
      if (!viewerId) return;
      const state = readHiddenAds(viewerId);
      if (state.units.includes(unit.id)) setAdUnitHidden(viewerId, unit.id, false);
      if (unit.advertiser.id && state.advertisers.includes(unit.advertiser.id)) setAdvertiserHidden(viewerId, unit.advertiser.id, false);
    };
    return (
      <div className="ui-card ui-card--flush">
        <div className="ui-row">
          {/* A span, not a <p>: the base stylesheet's paragraph margin would lift the words off the pill's centre line. */}
          <span className="ui-row-title min-w-0">{t('adsHiddenNotice')}</span>
          <button type="button" onClick={undo} className="ui-pill ui-pill--keep-label">
            {t('adsUndo')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div ref={exposureRef} data-ad-unit={unit.id} className="relative">
      <Link
        to={adDetailPath(unit.id, choice.placement)}
        state={adDetailState(choice)}
        onPointerDown={() => prefetchAdDetail()}
        onClick={() => trackAdOpen(choice, viewerId)}
        aria-label={`${label ?? t('sponsored')} · ${unit.advertiser.name} · ${unit.headline}`}
        className="group block rounded-sm border border-border bg-surface p-4 transition-colors hover:border-accent/40 sm:p-5"
      >
        <div className="flex items-start gap-4">
          {unit.image && (
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-sm border border-border bg-surface-2 sm:h-20 sm:w-20">
              <img
                src={mediaSrc(unit.image.url)}
                alt={unit.headline}
                className="h-full w-full object-cover"
                decoding="async"
                draggable={false}
              />
            </div>
          )}

          <div className="min-w-0 flex-1">
            {/* Room on the right for share + "…", which sit over this line. */}
            <div className="mb-1 flex min-w-0 items-center gap-2 pr-16">
              <span className="shrink-0 rounded-sm border border-accent/20 bg-accent/10 px-1.5 py-0.5 text-xs font-bold text-accent">
                {label ?? t('sponsored')}
              </span>
              <span className="flex min-w-0 items-center gap-1 text-xs font-bold text-muted-foreground">
                <span className="truncate">{unit.advertiser.name}</span>
                {unit.advertiser.verified && (
                  <BadgeCheck size={13} className="shrink-0 text-accent" aria-label={t('adsVerifiedAdvertiser')} />
                )}
                {choice.preview && <span className="shrink-0">· {t('adsPreviewBadge')}</span>}
              </span>
            </div>

            <h3 className="line-clamp-2 text-base font-semibold text-foreground transition-colors group-hover:text-accent">
              {unit.headline}
            </h3>
            {unit.body && (
              // line-clamp alone (it is block-level): a `block` beside it would win and undo the clamp.
              <span className="mt-1 line-clamp-2 text-sm font-semibold text-muted-foreground">{unit.body}</span>
            )}

            <div className="mt-3 flex min-w-0 items-center gap-3">
              <span className="ui-pill ui-pill--primary ui-pill--keep-label shrink-0">
                {adCtaLabel(t, unit.cta)}
              </span>
              <span className="min-w-0 truncate text-xs font-bold text-muted-foreground">{unit.destinationHost}</span>
            </div>
          </div>
        </div>
      </Link>

      <AdShareButton
        unitId={unit.id}
        title={unit.headline}
        placement={choice.placement}
        className="absolute right-10 top-2.5 h-8 w-8 sm:right-11 sm:top-3.5"
        iconSize={18}
      />
      <button
        type="button"
        onClick={() => { setMenuLoaded(true); setMenuOpen(true); }}
        aria-label={t('adsMenuTitle')}
        title={t('adsMenuTitle')}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        className="absolute right-2 top-2.5 inline-flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground sm:right-3 sm:top-3.5"
      >
        <MoreHorizontal size={18} />
      </button>
      {menuLoaded && (
        <Suspense fallback={null}>
          <AdMenu choice={choice} viewerId={viewerId} open={menuOpen} onClose={() => setMenuOpen(false)} onNotRelevant={onNotRelevant} />
        </Suspense>
      )}
    </div>
  );
}
