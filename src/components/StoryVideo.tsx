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

  const toggle = useCallback((event: React.MouseEvent | React.PointerEvent) => {
    // Both viewers turn pages on swipe/tap over the media; a play control that let the
    // gesture through would advance the story instead of starting it.
    event.stopPropagation();
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void video.play().then(() => setPaused(false)).catch(() => setPaused(true));
    } else {
      video.pause();
      setPaused(true);
    }
  }, []);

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
        loop
        muted={muted}
        playsInline
        // Nothing but the header until the viewer asks for the video. With no autoplay there
        // is no reason to spend anyone's mobile data on a story they may never open.
        preload="metadata"
        onPlay={() => setPaused(false)}
        onPause={() => setPaused(true)}
        onClick={toggle}
        onError={() => onError(storyId)}
        aria-label={alt}
        className={className}
      />

      {paused && (
        <button
          type="button"
          onClick={toggle}
          onPointerDown={(event) => event.stopPropagation()}
          onPointerUp={(event) => event.stopPropagation()}
          aria-label={playLabel}
          className="absolute inset-0 z-10 flex items-center justify-center bg-black/20 transition-colors hover:bg-black/30"
        >
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-md">
            <Play size={26} className="ml-0.5 fill-current" />
          </span>
        </button>
      )}
    </>
  );
}
