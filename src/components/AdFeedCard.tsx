import React, { Suspense, lazy, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import type { Session } from '@supabase/supabase-js';
import { BadgeCheck, MoreHorizontal } from 'lucide-react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { trackAdOpen, useAdExposure } from '../lib/ads/exposure';
import {
  isAdHidden,
  readHiddenAds,
  setAdUnitHidden,
  setAdvertiserHidden,
  useHiddenAdsVersion,
} from '../lib/ads/readerState';
import type { FeedAd } from '../lib/feedAds';
import { AD_MARK_STYLE, adCtaLabel, advertiserInitial } from './ads/adCopy';

// The menu and its sheets (why / hide / report) are downloaded the first time someone opens them,
// never with the Feed itself.
const AdMenu = lazy(() => import('./ads/AdMenu').then((m) => ({ default: m.AdMenu })));

interface AdFeedCardProps {
  ad: FeedAd;
  session: Session | null;
  className?: string;
}


/**
 * The sponsored card between posts on Home (HIMMIH Ads delivery v2, placement FEED).
 *
 * Built on PostCard's own anatomy so it reads as one more post while scrolling — the identity row
 * centred above a 4:5 card, the media filling it — while saying plainly what it is: the
 * advertiser's name (with HIMMIH's verification mark when they have it), "Sponsored" beside it, and
 * the "…" menu every ad carries (why am I seeing this, hide, report).
 *
 * The whole card opens the ad's HIMMIH page (`/publicidade/:id?p=FEED`), never the advertiser's site
 * directly: on an immigration platform the reader sees who is behind the offer and where the link
 * goes before leaving. That tap is reported as CLICK (never billed); the CTA on that page is the
 * LINK_CLICK a CPC campaign pays for.
 *
 * Every text is rendered as text, never as HTML — ad copy is third-party input.
 */
export function AdFeedCard({ ad, session, className }: AdFeedCardProps) {
  const { t } = useLanguage();
  const viewerId = session?.user?.id ?? null;
  const [menuOpen, setMenuOpen] = useState(false);
  // Kept mounted after the first open so the sheet can animate out when it closes.
  const [menuLoaded, setMenuLoaded] = useState(false);
  useHiddenAdsVersion();
  const hidden = isAdHidden(readHiddenAds(viewerId), ad.unit);
  const exposureRef = useAdExposure<HTMLAnchorElement>(hidden ? null : ad, viewerId);
  const { unit } = ad;

  if (hidden) {
    const undo = () => {
      if (!viewerId) return;
      const state = readHiddenAds(viewerId);
      if (state.units.includes(unit.id)) setAdUnitHidden(viewerId, unit.id, false);
      if (unit.advertiser.id && state.advertisers.includes(unit.advertiser.id)) {
        setAdvertiserHidden(viewerId, unit.advertiser.id, false);
      }
    };
    return (
      <div className={cn('w-full min-w-0 lg:mx-auto lg:max-w-[480px]', className)}>
        {/* The design system's text-and-control line (`ui-row`), so the words and the pill share
            one centre line and the card's own padding. */}
        <div className="ui-card ui-card--flush">
          <div className="ui-row">
            {/* A span, not a <p>: the base stylesheet gives every paragraph a 12px bottom margin,
                which would lift the words off the pill's centre line. */}
            <span className="ui-row-title min-w-0">{t('adsHiddenNotice')}</span>
            <button type="button" onClick={undo} className="ui-pill ui-pill--keep-label">
              {t('adsUndo')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn('w-full min-w-0 lg:mx-auto lg:max-w-[480px]', className)}
      data-ad-unit={unit.id}
    >
      {/* Identity row — PostCard's, with the advertiser where the author would be. */}
      <div className="mx-auto mb-0.5 flex w-fit max-w-full items-center justify-center gap-2 px-2">
        <div className="flex h-6 min-w-0 items-center gap-2 overflow-hidden">
          <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center text-[11px] font-bold leading-none text-foreground" style={AD_MARK_STYLE}>
            {advertiserInitial(unit.advertiser.name)}
          </span>
          <div className="flex h-6 min-w-0 items-center gap-1.5 leading-none">
            <span className="inline-flex h-6 min-w-0 items-center truncate text-[15px] font-semibold leading-none text-foreground">
              {unit.advertiser.name}
            </span>
            {unit.advertiser.verified && (
              <BadgeCheck size={15} className="shrink-0 text-accent" aria-label={t('adsVerifiedAdvertiser')} />
            )}
            <span className="shrink-0 text-xs text-muted-foreground" aria-hidden="true">•</span>
            <span className="shrink-0 text-xs font-medium text-muted-foreground">{t('sponsored')}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => { setMenuLoaded(true); setMenuOpen(true); }}
          className="inline-flex h-6 w-[38px] shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
          aria-label={t('adsMenuTitle')}
          title={t('adsMenuTitle')}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
        >
          <MoreHorizontal size={18} />
        </button>
      </div>

      <Link
        ref={exposureRef}
        to={`/publicidade/${unit.id}?p=${ad.placement}`}
        // The page explains "why this ad" with the reasons this slot was chosen for, when it has them.
        state={{ adReasons: ad.reasons }}
        onClick={() => trackAdOpen(ad, viewerId)}
        aria-label={`${t('sponsored')} · ${unit.advertiser.name} · ${unit.headline}`}
        className="ui-card ui-card--flush flex aspect-[4/5] flex-col overflow-hidden"
      >
        {unit.body && (
          <div className="px-[14px] pb-2 pt-[14px]">
            <p className="ui-row-desc line-clamp-3 whitespace-pre-line">{unit.body}</p>
          </div>
        )}

        <div className="relative min-h-0 flex-1 overflow-hidden bg-surface-2">
          {unit.image && (
            <img
              src={unit.image.url}
              alt={unit.headline}
              width={unit.image.width ?? undefined}
              height={unit.image.height ?? undefined}
              className="h-full w-full object-cover"
              loading="lazy"
              decoding="async"
              draggable={false}
            />
          )}
          {ad.preview && (
            <span className="absolute left-3 top-3 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-bold text-white">
              {t('adsPreviewBadge')}
            </span>
          )}
        </div>

        {/* Headline (up to two lines, as the Manager previews it), where the link goes, and the
            advertiser's call to action. Spans, so no paragraph margin skews the centre line. */}
        <div className="flex items-center gap-3 border-t border-border px-[14px] py-3">
          <div className="min-w-0 flex-1">
            {/* No `block` beside line-clamp: its display wins and the clamp is lost. */}
            <span className="ui-row-title line-clamp-2">{unit.headline}</span>
            <span className="ui-row-desc block truncate">{unit.destinationHost}</span>
          </div>
          <span className="ui-pill ui-pill--primary ui-pill--keep-label shrink-0 !font-bold !text-black">
            {adCtaLabel(t, unit.cta)}
          </span>
        </div>
      </Link>

      {menuLoaded && (
        <Suspense fallback={null}>
          <AdMenu choice={ad} viewerId={viewerId} open={menuOpen} onClose={() => setMenuOpen(false)} />
        </Suspense>
      )}
    </motion.div>
  );
}

export default AdFeedCard;
