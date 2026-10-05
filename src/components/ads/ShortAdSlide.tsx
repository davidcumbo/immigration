import React, { Suspense, lazy, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BadgeCheck, MoreVertical, Volume2, VolumeX } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { trackAdOpen, trackAdVideoComplete, useAdExposure, VIDEO_VIEWABLE_DWELL_MS } from '../../lib/ads/exposure';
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
import { cn } from '../../lib/utils';
import { ShortPlayer } from '../shorts/ShortPlayer';
import { AD_MARK_STYLE, adCtaLabel, advertiserInitial } from './adCopy';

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
 * A sponsored Short (HIMMIH Ads delivery v2, placement SHORTS): one full-screen video among the
 * Shorts, played by the Shorts' own player (ShortPlayer, through the shared element pool) so it
 * starts, sounds, pauses and recovers exactly like the clips around it — and records nothing into
 * the Shorts ranking.
 *
 * Laid out like a Short — the rail on the right, the words at the bottom left — with what an ad
 * must always show: the advertiser and "Sponsored", the "…" menu (why am I seeing this, hide,
 * report), and the call to action where a Short has its comment bar, opening the ad's HIMMIH page.
 * No likes, saves or comments: those belong to people's posts.
 *
 * Measured by useAdExposure with the video standard: IMPRESSION when it reaches the screen,
 * VIEWABLE after two continuous seconds at least half in view WHILE the video is really playing
 * (ShortPlayer `onPlayingChange`) — a refused autoplay or a failed clip is never billed as seen.
 * The clip's end is VIDEO_COMPLETE, and the feed moves on as after any Short.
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
  // "Viewed" means the video really played for two seconds on screen — never a poster left
  // behind by a refused autoplay or a clip that failed (what a CPM advertiser pays for).
  const [playing, setPlaying] = useState(false);
  const exposureRef = useAdExposure<HTMLElement>(hidden ? null : choice, viewerId, {
    dwellMs: VIDEO_VIEWABLE_DWELL_MS,
    viewable: playing,
  });
  // On /shorts there is no bottom navigation to clear; as a viewer over another page there is.
  const immersive = useLocation().pathname.startsWith('/shorts');
  const video = unit.video;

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
      className="relative h-full w-full overflow-hidden bg-black"
      aria-roledescription="Short"
      aria-label={`${t('sponsored')} · ${unit.advertiser.name} · ${unit.headline}`}
    >
      {hidden || !video ? (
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
          <ShortPlayer
            clip={{ url: video.url, poster: video.poster, width: video.width, height: video.height, label: unit.headline }}
            isActive={isActive}
            isNear={isNear}
            isNext={isNext}
            muted={muted}
            surface={surface}
            // The menu's sheets are over the video: it holds its frame while they are open.
            pauseOverride={menuOpen}
            onPlayingChange={setPlaying}
            onPlaybackComplete={onPlaybackComplete && (() => {
              trackAdVideoComplete(choice, viewerId);
              onPlaybackComplete();
            })}
          />

          {/* The rail, at the height the Shorts' own rail has, so nothing jumps on the swipe in. */}
          <div className={cn(
            'absolute right-2 z-20 flex flex-col items-center gap-3 md:bottom-[calc(4rem+env(safe-area-inset-bottom))]',
            immersive ? 'bottom-[calc(4rem+env(safe-area-inset-bottom))]' : 'bottom-[calc(9.125rem+env(safe-area-inset-bottom))]',
          )}>
            {isActive && (
              <RailControl
                label={muted ? t('unmute') : t('mute')}
                pressed={!muted}
                // Sound is granted per element and only inside a tap (shortsVideoPool.ts).
                onClick={() => {
                  if (muted) unlockShortVideoSound();
                  onToggleMuted();
                }}
              >
                {muted ? <VolumeX size={26} strokeWidth={2.2} /> : <Volume2 size={26} strokeWidth={2.2} />}
              </RailControl>
            )}
            <RailControl label={t('adsMenuTitle')} onClick={openMenu}>
              <MoreVertical size={26} strokeWidth={2.2} />
            </RailControl>
          </div>

          {/* Who is behind it, always, then the words. Text only — ad copy is third-party input. */}
          <div className={cn(
            'pointer-events-none absolute inset-x-0 z-10 p-3 pb-3 pr-14 md:bottom-[calc(3.5rem+env(safe-area-inset-bottom))]',
            immersive ? 'bottom-[calc(3.5rem+env(safe-area-inset-bottom))]' : 'bottom-[calc(6.625rem+env(safe-area-inset-bottom))]',
          )}>
            <div className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className="flex h-8 w-8 shrink-0 items-center justify-center text-xs font-bold text-foreground"
                style={AD_MARK_STYLE}
              >
                {advertiserInitial(unit.advertiser.name)}
              </span>
              <span className="truncate text-[15px] font-bold text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_10px_rgba(0,0,0,0.55)]">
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
              <p className="mt-1 line-clamp-2 max-w-xl text-[13px] font-semibold leading-[1.35] text-white/85 [text-shadow:0_1px_2px_rgba(0,0,0,0.95),0_0_10px_rgba(0,0,0,0.55)]">
                {unit.body}
              </p>
            )}
          </div>

          {/* Where a Short has its comment bar: the call to action, to the ad's HIMMIH page. */}
          <Link
            to={`/publicidade/${unit.id}?p=${choice.placement}`}
            state={{ adReasons: choice.reasons }}
            onClick={() => trackAdOpen(choice, viewerId)}
            aria-label={`${adCtaLabel(t, unit.cta)} · ${unit.destinationHost}`}
            className={cn(
              'ui-pill ui-pill--primary ui-pill--keep-label absolute inset-x-0 z-20 mx-3 !font-bold !text-black',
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
