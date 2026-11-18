import React, { Suspense, lazy, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BadgeCheck, MoreVertical, Volume2, VolumeX } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { adDetailPath, adDetailState, prefetchAdDetail } from '../../lib/ads/adDetailNav';
import {
  trackAdOpen,
  trackAdVideoComplete,
  useAdExposure,
  VIDEO_VIEWABLE_DWELL_MS,
  VIEWABLE_DWELL_MS,
} from '../../lib/ads/exposure';
import {
  isAdHidden,
  readHiddenAds,
  setAdUnitHidden,
  setAdvertiserHidden,
  useHiddenAdsVersion,
} from '../../lib/ads/readerState';
import type { AdSlotChoice } from '../../lib/ads/types';
import type { ShortsSurface } from '../../lib/shortsConfig';
import { unlockShortVideoSound } from '../../lib/shortsVideoPool';
import { mediaSrc } from '../../lib/platform';
import { cn } from '../../lib/utils';
import { Avatar } from '../Avatar';
import { ShortPlayer } from '../shorts/ShortPlayer';
import { adCtaLabel } from './adCopy';
import { AdShareButton } from './AdShareButton';

const AdMenu = lazy(() => import('./AdMenu').then((m) => ({ default: m.AdMenu })));

interface ShortAdSlideProps {
  choice: AdSlotChoice;
  viewerId: string | null;
  isActive: boolean;
  isNear: boolean;
  isNext: boolean;
  /** The feed-wide sound choice, shared with every Short around it. */
  muted: boolean;
  onToggleMuted: () => void;
  surface: ShortsSurface;
  /** The feed's move to the next card, for when the clip ends (only the active card gets it). */
  onPlaybackComplete?: () => void;
}

/** One rail control, drawn like the Shorts' own (ShortCard RailButton). */
function RailControl({ label, pressed, onClick, children }: {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={pressed}
      className="flex h-11 w-11 items-center justify-center rounded-full bg-transparent text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.55)] transition-transform active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
    >
      {children}
    </button>
  );
}

/**
 * A sponsored Short (HIMMIH Ads delivery v2, placement SHORTS): one full-screen card among the
 * Shorts — a video played by ShortPlayer (shared pool), or a still image filling the reel the same
 * way. Records nothing into the Shorts ranking.
 *
 * Laid out like a Short — avatar at the head of the right rail (same Avatar + white ring as
 * ShortCard), the words at the bottom left — with what an ad must always show: the advertiser and
 * "Sponsored", the "…" menu, and the call to action where a Short has its comment bar. No likes,
 * saves, comments or follow: those belong to people's posts.
 *
 * Measured by useAdExposure: video uses the two-second playing standard; an image uses the still
 * one-second viewable dwell.
 */
export function ShortAdSlide({
  choice, viewerId, isActive, isNear, isNext, muted, onToggleMuted, surface, onPlaybackComplete,
}: ShortAdSlideProps) {
  const { t } = useLanguage();
  const { unit } = choice;
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuLoaded, setMenuLoaded] = useState(false);
  useHiddenAdsVersion();
  const hidden = isAdHidden(readHiddenAds(viewerId), unit);
  const video = unit.video;
  const image = unit.image;
  const hasMedia = Boolean(video || image);
  // "Viewed" for video means the clip really played; for an image the on-screen dwell is enough.
  const [playing, setPlaying] = useState(false);
  const exposureRef = useAdExposure<HTMLElement>(hidden || !hasMedia ? null : choice, viewerId, {
    dwellMs: video ? VIDEO_VIEWABLE_DWELL_MS : VIEWABLE_DWELL_MS,
    viewable: video ? playing : true,
  });
  // On /shorts there is no bottom navigation to clear; as a viewer over another page there is.
  const immersive = useLocation().pathname.startsWith('/shorts');

  const undo = () => {
    if (!viewerId) return;
    const state = readHiddenAds(viewerId);
    if (state.units.includes(unit.id)) setAdUnitHidden(viewerId, unit.id, false);
    if (unit.advertiser.id && state.advertisers.includes(unit.advertiser.id)) setAdvertiserHidden(viewerId, unit.advertiser.id, false);
  };

  const openMenu = () => {
    setMenuLoaded(true);
    setMenuOpen(true);
  };

  return (
    <section
      ref={exposureRef}
      data-ad-unit={unit.id}
      data-always-dark
      className="relative h-full w-full overflow-hidden bg-black"
      aria-roledescription="Short"
      aria-label={`${t('sponsored')} · ${unit.advertiser.name} · ${unit.headline}`}
    >
      {hidden || !hasMedia ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center">
          {hidden && (
            <>
              <p className="text-sm font-bold text-white">{t('adsHiddenNotice')}</p>
              <button type="button" onClick={undo} className="ui-pill ui-pill--keep-label">
                {t('adsUndo')}
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          {video ? (
            <ShortPlayer
              clip={{ url: video.url, poster: video.poster, width: video.width, height: video.height, label: unit.headline }}
              isActive={isActive}
              isNear={isNear}
              isNext={isNext}
              muted={muted}
              surface={surface}
              pauseOverride={menuOpen}
              onPlayingChange={setPlaying}
              onPlaybackComplete={onPlaybackComplete && (() => {
                trackAdVideoComplete(choice, viewerId);
                onPlaybackComplete();
              })}
            />
          ) : (
            <img
              src={mediaSrc(image!.url)}
              alt=""
              className="absolute inset-0 h-full w-full object-contain"
              loading={isActive || isNear ? 'eager' : 'lazy'}
              decoding="async"
              referrerPolicy="no-referrer"
            />
          )}

          {/* The rail — avatar first, same place and ring as ShortCard, then sound (video) and menu. */}
          <div className={cn(
            'absolute right-2 z-20 flex flex-col items-center gap-3 md:bottom-[calc(4rem+env(safe-area-inset-bottom))]',
            immersive ? 'bottom-[calc(4rem+env(safe-area-inset-bottom))]' : 'bottom-[calc(9.125rem+env(safe-area-inset-bottom))]',
          )}>
            <div className="relative mb-2">
              <Link
                to={adDetailPath(unit.id, choice.placement)}
                state={adDetailState(choice)}
                onPointerDown={() => prefetchAdDetail()}
                onClick={() => trackAdOpen(choice, viewerId)}
                aria-label={unit.advertiser.name}
                className="block rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
              >
                <Avatar
                  src={unit.advertiser.avatarUrl}
                  alt={unit.advertiser.name}
                  className="h-11 w-11 rounded-full border-2 border-white"
                />
              </Link>
            </div>
            {video && isActive && (
              <RailControl
                label={muted ? t('unmute') : t('mute')}
                pressed={!muted}
                onClick={() => {
                  if (muted) unlockShortVideoSound();
                  onToggleMuted();
                }}
              >
                {muted ? <VolumeX size={26} strokeWidth={2.2} /> : <Volume2 size={26} strokeWidth={2.2} />}
              </RailControl>
            )}
            <AdShareButton
              unitId={unit.id}
              title={unit.headline}
              placement={choice.placement}
              iconSize={26}
              strokeWidth={2.2}
              className="flex h-11 w-11 items-center justify-center rounded-full bg-transparent text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.55)] transition-transform active:scale-90 hover:bg-transparent hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            />
            <RailControl label={t('adsMenuTitle')} onClick={openMenu}>
              <MoreVertical size={26} strokeWidth={2.2} />
            </RailControl>
          </div>

          {/* Who is behind it, always, then the words — name only here; avatar lives on the rail. */}
          <div className={cn(
            'pointer-events-none absolute inset-x-0 z-10 p-3 pb-3 pr-14 md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))]',
            immersive ? 'bottom-[calc(3.5rem+env(safe-area-inset-bottom))]' : 'bottom-[calc(6.625rem+env(safe-area-inset-bottom))]',
          )}>
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate fs-15 font-bold text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_10px_rgba(0,0,0,0.55)]">
                {unit.advertiser.name}
              </span>
              {unit.advertiser.verified && (
                <BadgeCheck size={15} className="shrink-0 text-accent" aria-label={t('adsVerifiedAdvertiser')} />
              )}
              <span className="shrink-0 rounded-full border border-white/30 px-1.5 py-0.5 text-xs font-bold text-white/85">
                {t('sponsored')}
                {choice.preview && ` · ${t('adsPreviewBadge')}`}
              </span>
            </div>
            <p className="mt-1.5 line-clamp-2 max-w-xl text-sm font-bold leading-[1.35] text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_10px_rgba(0,0,0,0.55)]">
              {unit.headline}
            </p>
            {unit.body && (
              <p className="mt-1 line-clamp-2 max-w-xl fs-13 font-semibold leading-[1.35] text-white/85 [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_10px_rgba(0,0,0,0.55)]">
                {unit.body}
              </p>
            )}
          </div>

          <Link
            to={adDetailPath(unit.id, choice.placement)}
            state={adDetailState(choice)}
            onPointerDown={() => prefetchAdDetail()}
            onClick={() => trackAdOpen(choice, viewerId)}
            aria-label={`${adCtaLabel(t, unit.cta)} · ${unit.destinationHost}`}
            className={cn(
              'ui-pill ui-pill--primary ui-pill--keep-label absolute inset-x-0 z-20 mx-3',
              'md:bottom-[calc(0.25rem+env(safe-area-inset-bottom))]',
              immersive ? 'bottom-[calc(0.25rem+env(safe-area-inset-bottom))]' : 'bottom-[calc(3.875rem+env(safe-area-inset-bottom))]',
            )}
          >
            {adCtaLabel(t, unit.cta)}
          </Link>
        </>
      )}

      {menuLoaded && (
        <Suspense fallback={null}>
          <AdMenu choice={choice} viewerId={viewerId} open={menuOpen} onClose={() => setMenuOpen(false)} />
        </Suspense>
      )}
    </section>
  );
}

export default ShortAdSlide;
