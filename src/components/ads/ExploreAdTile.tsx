import React, { Suspense, lazy, useState } from 'react';
import { Link } from 'react-router-dom';
import { MoreHorizontal, Play } from 'lucide-react';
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
import { mediaSrc } from '../../lib/platform';
import { AdShareButton } from './AdShareButton';

const AdMenu = lazy(() => import('./AdMenu').then((m) => ({ default: m.AdMenu })));

/**
 * A sponsored tile in the Explore grid (placement EXPLORE): the same 3:4 cell as the Shorts posters
 * around it, the creative cropped to fill it, "Sponsored" where the view count would be and the
 * advertiser's name at the bottom — the reader always knows which tile is paid for and by whom.
 * The "…" is a sibling of the link, never inside it (a button inside a link is not valid HTML and
 * steals the tap on touch screens). Tapping the tile opens the ad's page.
 */
export function ExploreAdTile({ choice, viewerId }: { choice: AdSlotChoice; viewerId: string | null }) {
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
      <div className="relative flex aspect-[3/4] flex-col items-center justify-center gap-2 bg-surface-2 px-2 text-center">
        <span className="fs-11 font-semibold text-muted-foreground">{t('adsHiddenNotice')}</span>
        <button type="button" onClick={undo} className="fs-11 font-bold text-accent hover:underline">
          {t('adsUndo')}
        </button>
      </div>
    );
  }

  return (
    <div ref={exposureRef} data-ad-unit={unit.id} className="group relative block aspect-[3/4] overflow-hidden bg-surface-2">
      <Link
        to={adDetailPath(unit.id, choice.placement)}
        state={adDetailState(choice)}
        onPointerDown={() => prefetchAdDetail()}
        onClick={() => trackAdOpen(choice, viewerId)}
        aria-label={`${t('sponsored')} · ${unit.advertiser.name} · ${unit.headline}`}
        className="absolute inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
      >
        {unit.image && (
          <img
            src={mediaSrc(unit.image.url)}
            alt={unit.headline}
            loading="lazy"
            decoding="async"
            draggable={false}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        )}
        {/* Same flat chips as the posters' view count — no gradients on this platform — sized to
            their text like those, never wider than the tile, and the label never under the "…". */}
        <span className="pointer-events-none absolute left-1.5 top-1.5 flex max-w-[calc(100%-5rem)] items-center gap-1 rounded-sm bg-black/55 px-1.5 py-0.5 fs-11 font-bold text-white">
          {/* A video ad shows its poster here, like the Shorts around it; it plays on its page. */}
          {unit.video && <Play size={10} className="shrink-0 fill-current" aria-hidden="true" />}
          <span className="truncate">{t('sponsored')}</span>
        </span>
        {choice.preview && (
          // Staff preview (?adsPreview=1): this tile is not live and nothing it sends is billed.
          <span className="pointer-events-none absolute left-1.5 top-8 max-w-[calc(100%-0.75rem)] truncate rounded-sm bg-black/55 px-1.5 py-0.5 fs-11 font-bold text-white">
            {t('adsPreviewBadge')}
          </span>
        )}
        <span className="pointer-events-none absolute bottom-1.5 left-1.5 max-w-[calc(100%-0.75rem)] truncate rounded-sm bg-black/55 px-1.5 py-0.5 fs-11 font-bold text-white">
          {unit.advertiser.name}
        </span>
      </Link>
      <AdShareButton
        unitId={unit.id}
        title={unit.headline}
        placement={choice.placement}
        iconSize={15}
        className="absolute right-8 top-1 h-7 w-7 bg-black/55 text-white transition-opacity hover:bg-black/55 hover:text-white hover:opacity-80"
      />
      <button
        type="button"
        onClick={() => { setMenuLoaded(true); setMenuOpen(true); }}
        aria-label={t('adsMenuTitle')}
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white transition-opacity hover:opacity-80"
      >
        <MoreHorizontal size={15} />
      </button>
      {menuLoaded && (
        <Suspense fallback={null}>
          <AdMenu choice={choice} viewerId={viewerId} open={menuOpen} onClose={() => setMenuOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
