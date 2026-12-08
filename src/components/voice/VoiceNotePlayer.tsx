import React from 'react';
import { mediaSrc } from '../../lib/platform';
import { cn } from '../../lib/utils';

/** Thin playback for a voice note URL — same native controls the group chat uses. */
export function VoiceNotePlayer({
  src,
  className,
  'aria-label': ariaLabel,
}: {
  src: string;
  className?: string;
  'aria-label'?: string;
}) {
  return (
    <audio
      src={mediaSrc(src)}
      controls
      preload="metadata"
      className={cn('w-full h-8 max-w-[260px]', className)}
      aria-label={ariaLabel}
    />
  );
}
