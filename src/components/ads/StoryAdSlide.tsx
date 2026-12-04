import React, { Suspense, lazy, useState } from 'react';
import { BadgeCheck, MoreHorizontal, Volume2, VolumeX, X } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { prefetchAdDetail } from '../../lib/ads/adDetailNav';
import { trackAdVideoComplete, useAdExposure } from '../../lib/ads/exposure';
import {
  isAdHidden,
  readHiddenAds,
  setAdUnitHidden,
  setAdvertiserHidden,
  useHiddenAdsVersion,
} from '../../lib/ads/readerState';
import type { AdSlotChoice } from '../../lib/ads/types';
import { StoryVideo } from '../StoryVideo';
import { ReflectiveMediaWash } from '../media/ReflectiveMediaWash';
import { AD_MARK_STYLE, adCtaLabel, advertiserInitial } from './adCopy';
import { AdShareButton } from './AdShareButton';
import { mediaSrc } from '../../lib/platform';

const AdMenu = lazy(() => import('./AdMenu').then((m) => ({ default: m.AdMenu })));

/** A public ad clip has no token to renew: a failed load simply retries the same URL. */
const noRetryToken = () => {};

interface StoryAdSlideProps {
  choice: AdSlotChoice;
  viewerId: string | null;
  /** The viewer's measured slide height (StoryLightbox `slideHeight`), or 0 before measuring. */
  height: number;
  /** This slide is the one on screen. */
  active: boolean;
  /** 0..1 fill of the progress bar while active. */
  progress: number;
  onClose: () => void;
  /** The reader chose to open the ad (its HIMMIH page). */
  onOpen: (choice: AdSlotChoice) => void;
  /** The ad's menu opened or closed — the viewer pauses auto-advance while it is open. */
  onMenuOpenChange: (open: boolean) => void;
  /** A video ad: the viewer's sound setting (the one video stories use) and its toggle. */
  muted: boolean;
  onToggleMute: () => void;
  /** Press-and-hold, or a sheet over the slide: a playing video holds its frame. */
  holdPaused: boolean;
  /** A video ad started playing: from here the bar follows the video, not the timer. */
  onVideoPlay: () => void;
  onVideoProgress: (ratio: number) => void;
  /** A video ad played to its end: the viewer turns the page. */
  onVideoEnded: () => void;
}

/**
 * A sponsored slide in the Stories viewer (placement STORIES), dressed like the story slides
 * around it — one progress segment, the advertiser where the author would be, "Sponsored", the
 * "…" menu every ad carries — with the creative shown whole on black rather than cropped to 9:16:
 * a feed-shaped image keeps everything the advertiser put in it. No full-screen blur behind it, on
 * purpose: a blurred full-bleed layer costs a low-end phone frames during the cube turn.
 *
 * Measured to the IAB standard by useAdExposure on the snap element itself (never the face the
 * cube rotates): IMPRESSION when it reaches the screen, VIEWABLE after a second at least half in
 * view. The CTA opens the ad's page, where leaving for the advertiser is the billed LINK_CLICK.
 *
 * A video ad plays like a video story, through the same StoryVideo: its poster with a play control,
 * never on its own (the platform's rule outside Shorts). Unplayed, the slide runs on the timer like
 * an image ad; once played, the bar follows the video and the page turns at its end
 * (VIDEO_COMPLETE).
 */
export function StoryAdSlide({
  choice, viewerId, height, active, progress, onClose, onOpen, onMenuOpenChange,
  muted, onToggleMute, holdPaused, onVideoPlay, onVideoProgress, onVideoEnded,
}: StoryAdSlideProps) {
  const { t } = useLanguage();
  const { unit } = choice;
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuLoaded, setMenuLoaded] = useState(false);
  useHiddenAdsVersion();
  const hidden = isAdHidden(readHiddenAds(viewerId), unit);
  const exposureRef = useAdExposure<HTMLDivElement>(hidden ? null : choice, viewerId);

  const setMenu = (open: boolean) => {
    if (open) setMenuLoaded(true);
    setMenuOpen(open);
    onMenuOpenChange(open);
  };

  const undo = () => {
    if (!viewerId) return;
    const state = readHiddenAds(viewerId);
    if (state.units.includes(unit.id)) setAdUnitHidden(viewerId, unit.id, false);
    if (unit.advertiser.id && state.advertisers.includes(unit.advertiser.id)) setAdvertiserHidden(viewerId, unit.advertiser.id, false);
  };

  return (
    <div
      ref={exposureRef}
      data-ad-unit={unit.id}
      data-always-dark
      style={height ? { height } : undefined}
      className="relative h-full w-full snap-start"
    >
      {/* The FACE the viewer's cube rotates (see StoryLightbox applyCube). */}
      <div className="absolute inset-0 bg-black will-change-transform [backface-visibility:hidden]">
        {hidden ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center">
            <p className="text-sm font-bold text-white">{t('adsHiddenNotice')}</p>
            <button type="button" onClick={undo} className="ui-pill ui-pill--keep-label">
              {t('adsUndo')}
            </button>
          </div>
        ) : (
          <>
            {unit.video ? (
              <StoryVideo
                storyId={`ad-${unit.id}`}
                publicSrc={unit.video.url}
                posterUrl={unit.video.poster}
                token={undefined}
                active={active}
                muted={muted}
                onError={noRetryToken}
                alt={unit.headline}
                playLabel={t('playStoryVideo')}
                onPlay={active ? onVideoPlay : undefined}
                onProgress={active ? onVideoProgress : undefined}
                onEnded={active ? () => { trackAdVideoComplete(choice, viewerId); onVideoEnded(); } : undefined}
                holdPaused={holdPaused}
                failedLabel={t('adsVideoFailed')}
                retryLabel={t('retry')}
              />
            ) : unit.image && (
              <>
                <ReflectiveMediaWash src={unit.image.url} />
                <img
                  src={mediaSrc(unit.image.url)}
                  alt={unit.headline}
                  width={unit.image.width ?? undefined}
                  height={unit.image.height ?? undefined}
                  decoding="async"
                  draggable={false}
                  className="absolute left-1/2 top-1/2 z-[1] h-auto w-auto max-h-full max-w-full -translate-x-1/2 -translate-y-1/2 object-contain"
                />
              </>
            )}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/50 via-transparent to-black/60" />
          </>
        )}

        <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex gap-1">
          <div className="h-0.5 flex-1 overflow-hidden rounded-full bg-white/30">
            <div className="h-full bg-white" style={{ width: `${(active ? progress : 0) * 100}%` }} />
          </div>
        </div>

        <div className="absolute inset-x-3 top-6 z-10 flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center text-xs font-bold text-foreground"
              style={AD_MARK_STYLE}
            >
              {advertiserInitial(unit.advertiser.name)}
            </span>
            <div className="min-w-0">
              <span className="flex min-w-0 items-center gap-1 text-sm font-bold text-white">
                <span className="truncate">{unit.advertiser.name}</span>
                {unit.advertiser.verified && <BadgeCheck size={14} className="shrink-0 text-accent" aria-label={t('adsVerifiedAdvertiser')} />}
              </span>
              <span className="block text-xs font-semibold text-white/70">
                {t('sponsored')}
                {choice.preview && ` · ${t('adsPreviewBadge')}`}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2.5">
            {!hidden && unit.video && active && (
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={muted ? t('unmute') : t('mute')}
                aria-pressed={!muted}
                className="p-1 text-white transition-opacity hover:opacity-70"
              >
                {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
            )}
            {!hidden && (
              <AdShareButton
                unitId={unit.id}
                title={unit.headline}
                placement={choice.placement}
                iconSize={18}
                className="p-1 text-white transition-opacity hover:bg-transparent hover:text-white hover:opacity-70"
              />
            )}
            {!hidden && (
              <button
                type="button"
                onClick={() => setMenu(true)}
                aria-label={t('adsMenuTitle')}
                aria-haspopup="dialog"
                aria-expanded={menuOpen}
                className="p-1 text-white transition-opacity hover:opacity-70"
              >
                <MoreHorizontal size={18} />
              </button>
            )}
            <button type="button" onClick={onClose} aria-label={t('close')} className="p-1 text-white transition-opacity hover:opacity-70">
              <X size={20} />
            </button>
          </div>
        </div>

        {!hidden && (
          <div className="absolute inset-x-3 bottom-4 z-10 flex flex-col gap-2">
            <span className="text-sm font-bold leading-tight text-white">{unit.headline}</span>
            {unit.body && <span className="line-clamp-2 text-xs font-semibold text-white/80">{unit.body}</span>}
            <button
              type="button"
              onPointerDown={() => prefetchAdDetail()}
              onClick={() => onOpen(choice)}
              className="ui-pill ui-pill--primary ui-pill--keep-label mt-1 w-full"
            >
              {adCtaLabel(t, unit.cta)}
            </button>
            <span className="truncate text-center text-xs font-semibold text-white/60">{unit.destinationHost}</span>
          </div>
        )}

        <div data-cube-shade aria-hidden className="pointer-events-none absolute inset-0 z-[40] bg-black opacity-0" />
      </div>

      {menuLoaded && (
        <Suspense fallback={null}>
          <AdMenu choice={choice} viewerId={viewerId} open={menuOpen} onClose={() => setMenu(false)} />
        </Suspense>
      )}
    </div>
  );
}
