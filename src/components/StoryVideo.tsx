import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { storyVideoUrl, type StoryPlaybackToken } from '../lib/storyVideoUpload';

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
   * it (as /turismo's own reader does) and the video plays exactly as before.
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
}

/**
 * A video story's media, shared by both viewers (the feed's StoryLightbox and /turismo's
 * vertical reader) so the poster fallback, the mount rule and the token-error retry exist
 * once rather than twice.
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
 * `object-contain` throughout: a story video is never cropped. A clip that is not 9:16 is
 * letterboxed rather than having its subject cut in half — the composer does not crop it
 * either, so cropping here would show the user something different from what they posted.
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
  className = 'absolute inset-0 w-full h-full object-contain',
  onProgress,
  onEnded,
  holdPaused = false,
}: StoryVideoProps) {
  const src = storyVideoUrl(storyId, token);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [paused, setPaused] = useState(true);

  // Leaving the slide stops it and rewinds, so coming back offers the story from the start
  // rather than resuming something the viewer never chose to begin.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || active) return;
    video.pause();
    video.currentTime = 0;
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
      void video.play().then(() => setPaused(false)).catch(() => setPaused(true));
    } else {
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
   * Nothing is stopped now. The pointer events reach the viewer exactly as they do over a
   * photo, and playback is triggered only when the gesture was actually a TAP — a click that
   * followed a drag is ignored here and left to the viewer, which turns the page on it.
   * A keyboard activation records no pointer at all and counts as a tap.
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

  const activate = useCallback(() => {
    const dragged = gesture.current?.dragged ?? false;
    gesture.current = null;
    if (dragged) return;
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
      <img src={posterUrl} alt={alt} referrerPolicy="no-referrer" className={className} />
    ) : (
      <div className={className} aria-label={alt} />
    );
  }

  return (
    <>
      <video
        ref={videoRef}
        key={storyId}
        src={src}
        poster={posterUrl || undefined}
        loop={!onEnded}
        muted={muted}
        playsInline
        // Nothing but the header until the viewer asks for the video. With no autoplay there
        // is no reason to spend anyone's mobile data on a story they may never open.
        preload="metadata"
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        onTimeUpdate={handleTimeUpdate}
        onEnded={handleEnded}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onClick={activate}
        onError={() => onError(storyId)}
        aria-label={alt}
        className={className}
      />

      {paused && (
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
