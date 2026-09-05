import React from 'react';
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
  className?: string;
}

/**
 * A video story's media, shared by both viewers (the feed's StoryLightbox and /turismo's
 * vertical reader) so the poster fallback, the mount rule and the token-error retry exist
 * once rather than twice.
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
  className = 'absolute inset-0 w-full h-full object-contain',
}: StoryVideoProps) {
  const src = storyVideoUrl(storyId, token);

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
    <video
      key={storyId}
      src={src}
      poster={posterUrl || undefined}
      autoPlay
      loop
      muted={muted}
      playsInline
      preload="metadata"
      onError={() => onError(storyId)}
      aria-label={alt}
      className={className}
    />
  );
}
