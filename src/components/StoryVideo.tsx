import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { storyVideoUrl, type StoryPlaybackToken } from '../lib/storyVideoUpload';
import { mediaSrc } from '../lib/platform';
import { ReflectiveMediaWash } from './media/ReflectiveMediaWash';
import { StorySharpImage, StorySharpVideo } from './media/StorySharpMedia';
import { cn } from '../lib/utils';

/** Waits before each automatic reload of a story video that errored; then it asks. */
const RETRY_DELAYS_MS = [400, 1500, 4000];

interface StoryVideoProps {
  storyId: string;
  /**
   * The story's `media_url` — for a video story that IS the poster frame, served on the
   * public /media route. Painted immediately so the panel never flashes black while the
   * first bytes arrive, and left in place as the still image whenever the slide is not the
   * active one.
   */
  posterUrl: string | null;
  token: StoryPlaybackToken | undefined;
  /**
   * Only the active slide mounts a real <video>. Everything else renders the poster as an
   * <img>. This is not a nicety: a vertical story list mounts every slide at once, and a
   * page full of live decoders is the single most reliable way to kill a mid-range Android
   * device — the same reason the Shorts feed keeps a mount window of one.
   */
  active: boolean;
  muted: boolean;
  onError: (storyId: string) => void;
  alt: string;
  /** Label for the play control. */
  playLabel: string;
  className?: string;
  /**
   * Fires on every `timeupdate` with `currentTime / duration` — how the story lightbox's
   * progress bar tracks a video in real time instead of running its own fixed timer. Omit
   * it (as the sponsored slides do) and the video plays exactly as before.
   */
  onProgress?: (ratio: number) => void;
  /**
   * Fires once, on `ended`. Also switches `loop` off for this element: a caller that wants
   * to know when playback finishes wants it to actually finish, not restart under it. Omit
   * it and the video loops forever, same as always.
   */
  onEnded?: () => void;
  /**
   * The viewer's press-and-hold pause. Holds playback while true and picks it back up when
   * released — but only if it was actually playing, so this never starts a video the way
   * autoplay would.
   */
  holdPaused?: boolean;
  /**
   * A public clip played instead of the story's own token route — a sponsored video (HIMMIH Ads:
   * the Stories slide and the Feed card), served same-origin from /media. `storyId` then only
   * keys the element, and `token` is not used.
   */
  publicSrc?: string;
  /** The failure message and its button, in the reader's language (they default to Portuguese). */
  failedLabel?: string;
  retryLabel?: string;
  /** Playback started or resumed — the moment a sponsored slide hands its timer to the video. */
  onPlay?: () => void;
}

/**
 * A video story's media, shared by the story viewer (StoryLightbox) and the sponsored video
 * slides, so the poster fallback, the mount rule and the token-error retry exist once.
 *
 * PLAYBACK IS ALWAYS USER-INITIATED — there is no autoplay. Opening a story shows its poster
 * frame with a play control over it, and nothing is fetched beyond metadata until someone
 * asks for it. That is the owner's call, and it has two useful consequences: a story never
 * starts making noise on its own, and scrolling past a video costs the viewer no video data
 * at all.
 *
 * Because playback now follows a tap, the video does NOT need to be muted to be allowed to
 * start — the gesture is what browsers require, and muting was only ever there to get past
 * autoplay policy. The viewers' mute controls stay, defaulting to sound on.
 *
 * Fit with `contain` and never upscale past natural pixels: a story video is never cropped.
 * Leftover bands inside the 9:16 card are a frosted reflection of the poster (owner 2026-12-04).
 */
export function StoryVideo({
  storyId,
  posterUrl,
  token,
  active,
  muted,
  onError,
  alt,
  playLabel,
  // Kept for callers; sharp media uses pixel layout (StorySharp*). Positioning classes ignored.
  className = '',
  onProgress,
  onEnded,
  holdPaused = false,
  publicSrc,
  failedLabel = 'Não foi possível reproduzir este vídeo.',
  retryLabel = 'Tentar novamente',
  onPlay,
}: StoryVideoProps) {
  const src = publicSrc ?? storyVideoUrl(storyId, token);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [paused, setPaused] = useState(true);
  // Asked to play and has nothing to show yet. Without this the tap on "play" looked like
  // it had done nothing while a slow connection fetched the first frames.
  const [buffering, setBuffering] = useState(false);
  // Retries ran out. The poster stays, with a way to try again — never a silent dead frame.
  const [failed, setFailed] = useState(false);
  const attempts = useRef(0);
  const retryTimer = useRef<number | null>(null);
  /** The viewer had pressed play, so a recovered video should carry on by itself. */
  const wantsPlay = useRef(false);

  useEffect(() => () => {
    if (retryTimer.current !== null) window.clearTimeout(retryTimer.current);
  }, []);

  // A new story, or a renewed token, starts clean.
  useEffect(() => {
    attempts.current = 0;
    setFailed(false);
    setBuffering(false);
  }, [storyId, src]);

  /**
   * The media request or the decode failed. The first failure is most often a token that
   * aged out while the viewer sat on the page, so the caller is asked for a fresh one (it
   * re-mints once per story). Either way the element is reloaded on its own, from where it
   * was, with a growing delay — and only after that is exhausted does the viewer see a
   * message, with a button.
   */
  const recover = useCallback(() => {
    const video = videoRef.current;
    if (!video || retryTimer.current !== null) return;
    const attempt = attempts.current++;
    if (attempt === 0) onError(storyId);
    if (attempt >= RETRY_DELAYS_MS.length) {
      wantsPlay.current = false;
      setBuffering(false);
      setFailed(true);
      return;
    }
    const resumeAt = video.currentTime;
    retryTimer.current = window.setTimeout(() => {
      retryTimer.current = null;
      const current = videoRef.current;
      if (!current) return;
      current.load();
      if (resumeAt > 0) {
        current.addEventListener('loadedmetadata', () => {
          if (Number.isFinite(current.duration) && resumeAt < current.duration) current.currentTime = resumeAt;
        }, { once: true });
      }
      if (wantsPlay.current) void current.play().catch(() => {});
    }, RETRY_DELAYS_MS[attempt]);
  }, [onError, storyId]);

  const retryNow = useCallback(() => {
    attempts.current = 0;
    setFailed(false);
    wantsPlay.current = true;
    setBuffering(true);
    const video = videoRef.current;
    if (!video) return;
    video.load();
    void video.play().catch(() => setBuffering(false));
  }, []);

  // Leaving the slide stops it and rewinds, so coming back offers the story from the start
  // rather than resuming something the viewer never chose to begin.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || active) return;
    video.pause();
    video.currentTime = 0;
    wantsPlay.current = false;
    setBuffering(false);
    setPaused(true);
  }, [active]);

  // A new story in the same element must not inherit the previous one's playing state.
  useEffect(() => setPaused(true), [storyId, src]);

  // Press-and-hold: hold the frame while the finger is down, resume on release. Only what
  // was already playing is resumed, so a held-then-released poster stays a poster.
  const resumeOnRelease = useRef(false);
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !active) return;
    if (holdPaused) {
      resumeOnRelease.current = !video.paused;
      if (!video.paused) video.pause();
    } else if (resumeOnRelease.current) {
      resumeOnRelease.current = false;
      void video.play().catch(() => {});
    }
  }, [holdPaused, active]);

  const toggle = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      wantsPlay.current = true;
      setBuffering(true);
      void video.play().then(() => setPaused(false)).catch(() => {
        setBuffering(false);
        setPaused(true);
      });
    } else {
      wantsPlay.current = false;
      setBuffering(false);
      video.pause();
      setPaused(true);
    }
  }, []);

  /**
   * Tap-versus-swipe, because the play control must not eat the page turn.
   *
   * The first version of this stopped pointer propagation so a tap could not advance the
   * story. That also swallowed SWIPES: with the video paused, the control covered the whole
   * frame, so dragging across it never reached the viewer's own handlers and the story would
   * not turn until you had started the video. Blocking the gesture was the wrong tool.
   *
   * Pointer events still reach the viewer, the same as over a photo. A click that followed
   * a drag is ignored. A tap on either side is left to the viewer, which turns the page.
   * A tap in the centre plays or pauses and does not also turn the page. A keyboard
   * activation records no pointer at all and counts as a tap.
   */
  const gesture = useRef<{ x: number; y: number; dragged: boolean } | null>(null);

  const onPointerDown = useCallback((event: React.PointerEvent) => {
    gesture.current = { x: event.clientX, y: event.clientY, dragged: false };
  }, []);

  const onPointerMove = useCallback((event: React.PointerEvent) => {
    const start = gesture.current;
    if (!start) return;
    // Well below the viewers' own 50px page-turn threshold: this only has to be big enough
    // to tell a deliberate drag from the wobble in a real finger tap.
    if (Math.abs(event.clientX - start.x) > 10 || Math.abs(event.clientY - start.y) > 10) {
      start.dragged = true;
    }
  }, []);

  const activate = useCallback((event: React.MouseEvent<HTMLElement>) => {
    const dragged = gesture.current?.dragged ?? false;
    gesture.current = null;
    if (dragged) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    // The side bands turn the page (the viewer's own click). The centre plays or pauses.
    if (rect.width > 0 && (x < rect.width * 0.28 || x > rect.width * 0.72)) return;
    event.stopPropagation();
    toggle();
  }, [toggle]);

  const handleTimeUpdate = useCallback(() => {
    const video = videoRef.current;
    if (!video || !onProgress || !video.duration || Number.isNaN(video.duration)) return;
    onProgress(Math.min(1, video.currentTime / video.duration));
  }, [onProgress]);

  const handleEnded = useCallback(() => {
    setPaused(true);
    onEnded?.();
  }, [onEnded]);

  // No token yet (still minting), or refused (expired/deleted/draft) — show the poster.
  // Deliberately not an error state: the poster is a real frame of the story, so this
  // degrades to "the story, not moving" rather than to a broken tile.
  if (!active || !src) {
    return posterUrl ? (
      <>
        <ReflectiveMediaWash src={posterUrl} />
        <StorySharpImage src={posterUrl} alt={alt} className={className} />
      </>
    ) : (
      <div className={cn(className, 'absolute inset-0 bg-black')} aria-label={alt} />
    );
  }

  return (
    <>
      <ReflectiveMediaWash src={posterUrl} />
      <StorySharpVideo
        key={storyId}
        src={src}
        probeSrc={posterUrl}
        alt={alt}
        className={className}
        videoRef={videoRef}
        videoProps={{
          poster: mediaSrc(posterUrl || undefined) || undefined,
          loop: !onEnded,
          muted,
          playsInline: true,
          // Nothing but the header until the viewer asks for the video. With no autoplay there
          // is no reason to spend anyone's mobile data on a story they may never open.
          preload: 'metadata',
          onPlay: () => { setPaused(false); onPlay?.(); },
          onPause: () => setPaused(true),
          onPlaying: () => { setBuffering(false); attempts.current = 0; },
          onWaiting: () => { if (wantsPlay.current) setBuffering(true); },
          onTimeUpdate: handleTimeUpdate,
          onEnded: handleEnded,
          onPointerDown,
          onPointerMove,
          onClick: activate,
          onError: recover,
        }}
      />

      {buffering && !failed && (
        <div aria-hidden className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="h-9 w-9 animate-spin rounded-full border-2 border-white/30 border-t-white/90" />
        </div>
      )}

      {failed && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-black/60 px-8 text-center">
          <p className="text-sm font-semibold text-error">{failedLabel}</p>
          <button
            type="button"
            onClick={retryNow}
            className="rounded-full border border-white/40 px-4 py-1.5 text-xs font-semibold text-white hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            {retryLabel}
          </button>
        </div>
      )}

      {paused && !buffering && !failed && (
        <>
          {/* Dimming only. `pointer-events-none` is what keeps a swipe that starts anywhere
              on the frame reaching the viewer's page-turn handlers. */}
          <div aria-hidden className="pointer-events-none absolute inset-0 z-10 bg-black/20" />

          {/* Sized to the control, NOT the frame. A full-bleed button is what made the story
              feel stuck: it covered every pixel a swipe could start on. */}
          <button
            type="button"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onClick={activate}
            aria-label={playLabel}
            className="absolute left-1/2 top-1/2 z-20 flex h-16 w-16 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md transition-colors hover:bg-black/70"
          >
            <Play size={26} className="ml-0.5 fill-current" />
          </button>
        </>
      )}
    </>
  );
}
