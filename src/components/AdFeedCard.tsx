import React, { Suspense, lazy, useCallback, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useInView } from 'motion/react';
import { motionSprings } from '../lib/motion';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import type { Session } from '@supabase/supabase-js';
import { BadgeCheck, MoreHorizontal, Volume2, VolumeX } from 'lucide-react';
import { cn } from '../lib/utils';
import { preloadOpeningImages } from '../lib/openingMedia';
import { useLanguage } from '../lib/LanguageContext';
import { useDataSaver } from './media/HeldPhoto';
import { adDetailPath, adDetailState, prefetchAdDetail } from '../lib/ads/adDetailNav';
import { trackAdOpen, trackAdVideoComplete, useAdExposure } from '../lib/ads/exposure';
import {
  isAdHidden,
  readHiddenAds,
  setAdUnitHidden,
  setAdvertiserHidden,
  useHiddenAdsVersion,
} from '../lib/ads/readerState';
import type { FeedAd } from '../lib/feedAds';
import { AD_MARK_STYLE, adCtaLabel, advertiserInitial } from './ads/adCopy';
import { AdShareButton } from './ads/AdShareButton';
import { StoryVideo } from './StoryVideo';
import { mediaSrc } from '../lib/platform';

// The menu and its sheets (why / hide / report) are downloaded the first time someone opens them,
// never with the Feed itself.
const AdMenu = lazy(() => import('./ads/AdMenu').then((m) => ({ default: m.AdMenu })));

/** A public ad clip has no token to renew: a failed load simply retries the same URL. */
const noRetryToken = () => {};

/**
 * A video ad's frame in the Feed card. Its own component so its in-view observer starts with the
 * element there — including when an ad hidden and brought back with "Undo" mounts again.
 */
function FeedAdVideo({ ad, viewerId }: { ad: FeedAd; viewerId: string | null }) {
  const { t } = useLanguage();
  const saver = useDataSaver();
  const { unit } = ad;
  // A video only holds a player while some of it is on screen; scrolled away it rewinds to its poster.
  const frameRef = useRef<HTMLDivElement>(null);
  const inView = useInView(frameRef);
  // The reader started it, so it plays with sound — StoryVideo's own default — until they mute it.
  const [muted, setMuted] = useState(false);
  if (!unit.video) return null;
  return (
    <div ref={frameRef} className="relative min-h-0 flex-1 overflow-hidden bg-black">
      <StoryVideo
        storyId={`ad-${unit.id}`}
        publicSrc={unit.video.url}
        posterUrl={unit.video.poster}
        token={undefined}
        active={inView && !saver}
        muted={muted}
        onError={noRetryToken}
        alt={unit.headline}
        playLabel={t('playStoryVideo')}
        onEnded={() => trackAdVideoComplete(ad, viewerId)}
        failedLabel={t('adsVideoFailed')}
        retryLabel={t('retry')}
        // Cropped to the card like an image ad; the ad's page shows the whole frame.
        className="absolute inset-0 h-full w-full object-cover"
      />
      {inView && (
        <button
          type="button"
          onClick={() => setMuted((m) => !m)}
          aria-label={muted ? t('unmute') : t('mute')}
          aria-pressed={!muted}
          className="absolute bottom-3 right-3 z-20 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/75"
        >
          {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
        </button>
      )}
      {ad.preview && (
        <span className="pointer-events-none absolute left-3 top-3 z-20 rounded-full bg-black/60 px-2 py-0.5 fs-11 font-bold text-white">
          {t('adsPreviewBadge')}
        </span>
      )}
    </div>
  );
}

interface AdFeedCardProps {
  ad: FeedAd;
  session: Session | null;
  className?: string;
  priority?: boolean;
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
 * A VIDEO ad shows its poster with a play control and plays only when the reader taps it — the
 * platform's rule everywhere outside Shorts: nothing in the Feed moves or spends data on its own.
 * It plays through StoryVideo (the video stories' player), so its media is not a link: the text
 * above and the strip below open the ad's page instead, and the clip's end is VIDEO_COMPLETE.
 *
 * Every text is rendered as text, never as HTML — ad copy is third-party input.
 */
export function AdFeedCard({ ad, session, className, priority = false }: AdFeedCardProps) {
  const reduceMotion = usePlatformReducedMotion();
  const { t } = useLanguage();
  const viewerId = session?.user?.id ?? null;
  const [menuOpen, setMenuOpen] = useState(false);
  // Kept mounted after the first open so the sheet can animate out when it closes.
  const [menuLoaded, setMenuLoaded] = useState(false);
  useHiddenAdsVersion();
  const hidden = isAdHidden(readHiddenAds(viewerId), ad.unit);
  const exposureRef = useAdExposure<Element>(hidden ? null : ad, viewerId);
  // The card is measured whichever element it is: the link (an image ad) or the frame (a video ad).
  const measure = useCallback((element: Element | null) => { exposureRef.current = element; }, [exposureRef]);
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

  // Only a visible, allowed opening ad may warm its still image; never its video bytes.
  if (priority && unit.video?.poster) preloadOpeningImages([unit.video.poster]);

  return (
    <motion.div
      data-motion-reveal="managed"
      initial={reduceMotion || priority ? false : { opacity: 0, y: 22, scale: 0.985 }}
      animate={reduceMotion || priority ? { opacity: 1, y: 0, scale: 1 } : undefined}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.14 }}
      transition={reduceMotion ? { duration: 0 } : motionSprings.card}
      className={cn('w-full min-w-0 lg:mx-auto lg:max-w-[480px]', className)}
      data-ad-unit={unit.id}
    >
      {/* Identity row — PostCard's, with the advertiser where the author would be. */}
      <div className="mx-auto mb-0.5 flex w-fit max-w-full items-center justify-center gap-2 px-2">
        <div className="flex h-6 min-w-0 items-center gap-2 overflow-hidden">
          <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center fs-11 font-bold leading-none text-foreground" style={AD_MARK_STYLE}>
            {advertiserInitial(unit.advertiser.name)}
          </span>
          <div className="flex h-6 min-w-0 items-center gap-1.5 leading-none">
            <span className="inline-flex h-6 min-w-0 items-center truncate fs-15 font-semibold leading-none text-foreground">
              {unit.advertiser.name}
            </span>
            {unit.advertiser.verified && (
              <BadgeCheck size={15} className="shrink-0 text-accent" aria-label={t('adsVerifiedAdvertiser')} />
            )}
            <span className="shrink-0 text-xs text-muted-foreground" aria-hidden="true">•</span>
            <span className="shrink-0 text-xs font-medium text-muted-foreground">{t('sponsored')}</span>
          </div>
        </div>
        <AdShareButton
          unitId={unit.id}
          title={unit.headline}
          placement={ad.placement}
          className="h-6 w-[38px] shrink-0"
          iconSize={18}
        />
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

      {unit.video ? (
        <div ref={measure} className="ui-card ui-card--flush flex aspect-[4/5] flex-col overflow-hidden">
          {/* The same page as the strip below; one tab stop for the card is enough. */}
          {unit.body && (
            <Link
              to={adDetailPath(unit.id, ad.placement)}
              state={adDetailState(ad)}
              onPointerDown={() => prefetchAdDetail()}
              onClick={() => trackAdOpen(ad, viewerId)}
              tabIndex={-1}
              aria-hidden="true"
              className="block px-[14px] pb-2 pt-[14px]"
            >
              <p className="ui-row-desc line-clamp-3 whitespace-pre-line">{unit.body}</p>
            </Link>
          )}

          <FeedAdVideo ad={ad} viewerId={viewerId} />

          <Link
            to={adDetailPath(unit.id, ad.placement)}
            state={adDetailState(ad)}
            onPointerDown={() => prefetchAdDetail()}
            onClick={() => trackAdOpen(ad, viewerId)}
            aria-label={`${t('sponsored')} · ${unit.advertiser.name} · ${unit.headline}`}
            className="flex items-center gap-3 border-t border-border px-[14px] py-3"
          >
            <div className="min-w-0 flex-1">
              <span className="ui-row-title line-clamp-2">{unit.headline}</span>
              <span className="ui-row-desc block truncate">{unit.destinationHost}</span>
            </div>
            <span className="ui-pill ui-pill--primary ui-pill--keep-label shrink-0">
              {adCtaLabel(t, unit.cta)}
            </span>
          </Link>
        </div>
      ) : (
      <Link
        ref={measure}
        to={adDetailPath(unit.id, ad.placement)}
        // The page explains "why this ad" with the reasons this slot was chosen for, when it has them.
        state={adDetailState(ad)}
        onPointerDown={() => prefetchAdDetail()}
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
              src={mediaSrc(unit.image.url)}
              alt={unit.headline}
              width={unit.image.width ?? undefined}
              height={unit.image.height ?? undefined}
              className="h-full w-full object-cover"
              loading={priority ? 'eager' : 'lazy'}
              fetchPriority={priority ? 'high' : 'auto'}
              decoding="async"
              draggable={false}
            />
          )}
          {ad.preview && (
            <span className="absolute left-3 top-3 rounded-full bg-black/60 px-2 py-0.5 fs-11 font-bold text-white">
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
          <span className="ui-pill ui-pill--primary ui-pill--keep-label shrink-0">
            {adCtaLabel(t, unit.cta)}
          </span>
        </div>
      </Link>
      )}

      {menuLoaded && (
        <Suspense fallback={null}>
          <AdMenu choice={ad} viewerId={viewerId} open={menuOpen} onClose={() => setMenuOpen(false)} />
        </Suspense>
      )}
    </motion.div>
  );
}

export default AdFeedCard;
