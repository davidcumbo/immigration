import React from 'react';
import { mediaSrc } from '../../lib/platform';
import { cn } from '../../lib/utils';

/** Thin playback for a voice note URL — same native controls the group chat uses. */
export function VoiceNotePlayer({
  src,
  className,
  /** Feed post: full-bleed inside `feed-post-face` so the card radius clips the controls. */
  variant = 'inline',
  'aria-label': ariaLabel,
}: {
  src: string;
  className?: string;
  variant?: 'inline' | 'card';
  'aria-label'?: string;
}) {
  return (
    <audio
      src={mediaSrc(src)}
      controls
      preload="metadata"
      className={cn(
        variant === 'card'
          ? 'voice-note-player--card block h-12 w-full max-w-none'
          : 'h-8 w-full max-w-[260px]',
        className,
      )}
      aria-label={ariaLabel}
    />
  );
}
