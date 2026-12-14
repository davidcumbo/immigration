import React from 'react';
import { User } from 'lucide-react';
import { cn } from '../lib/utils';
import { mediaSrc } from '../lib/platform';
import { mediaThumbAvifUrl, mediaThumbWebpUrl } from '../lib/mediaVariants';
import { useStoryRingState, type StoryRingState } from '../lib/ActiveStoryAuthorsContext';

interface AvatarProps {
  src?: string | null;
  alt?: string;
  className?: string;
  iconClassName?: string;
  priority?: boolean;
  /**
   * When set, a live-story ring wraps this face only if that member has an active story
   * (Worker active-authors set). Ultra-colourful while any of their live stories are still
   * unread on this device; muted once every live story was opened. No live story → no ring.
   * Thin static band with a clear gap around the photo — never a disc over it.
   */
  userId?: string | null;
  /**
   * Force a ring state. Use `"none"` to suppress the ring (e.g. profile shell owns it).
   * When omitted, the shared active-authors map decides from `userId`.
   */
  storyRing?: StoryRingState;
  /** CSS view-transition-name for feed ↔ profile morph (Phase 2). */
  transitionName?: string;
}

function faceClasses(className: string | undefined, withRing: boolean): string {
  if (!withRing) return cn('object-cover shrink-0', className);
  // Size / shape stay on the ring; the face fills the inner disc.
  return cn(
    'h-full w-full min-h-0 min-w-0 object-cover',
    className
      ?.split(/\s+/)
      .filter((token) => token && !/^(w-|h-|min-w-|min-h-|max-w-|max-h-|sm:w-|sm:h-|md:w-|md:h-|lg:w-|lg:h-|xl:w-|xl:h-|rounded)/.test(token))
      .join(' '),
  );
}

function ringClasses(className: string | undefined, state: StoryRingState): string {
  return cn(
    // Outer padding = thin coloured rim only; the gap layer sits inside.
    'avatar-story-ring relative inline-flex shrink-0 overflow-visible rounded-full',
    state === 'seen' ? 'avatar-story-ring--seen' : 'avatar-story-ring--unseen',
    className,
  );
}

function wrapStoryRing(state: StoryRingState, face: React.ReactNode, className?: string) {
  if (state === 'none') return face;
  return (
    <span className={ringClasses(className, state)} data-story-ring={state}>
      {/* Opaque gap between the photo and the coloured rim (reference live-story contour). */}
      <span className="avatar-story-ring-gap">
        <span className="avatar-story-ring-face">
          {face}
        </span>
      </span>
    </span>
  );
}

export function Avatar({
  src,
  alt = 'Avatar',
  className,
  iconClassName,
  priority = false,
  userId,
  storyRing,
  transitionName,
}: AvatarProps) {
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  const fromAuthors = useStoryRingState(userId);
  const ring = storyRing ?? fromAuthors;
  const withRing = ring !== 'none';
  const transitionStyle = transitionName
    ? ({ viewTransitionName: transitionName } as React.CSSProperties)
    : undefined;

  // Associate a failure with the URL that failed. A newly saved avatar gets a fresh
  // load attempt instead of inheriting a transient error from the previous image.
  if (!src || failedSrc === src) {
    const face = (
      <div
        className={cn(
          'flex items-center justify-center bg-border overflow-hidden shrink-0',
          withRing ? faceClasses(className, true) : className,
        )}
        style={transitionStyle}
      >
        <User
          className={cn('text-muted-foreground', iconClassName || 'w-1/2 h-1/2')}
          strokeWidth={1.5}
        />
      </div>
    );
    return wrapStoryRing(ring, face, className);
  }

  const full = mediaSrc(src);
  const thumbAvif = mediaThumbAvifUrl(src);
  const thumbWebp = mediaThumbWebpUrl(src);
  const face = thumbAvif || thumbWebp ? (
    <picture style={transitionStyle}>
      {thumbAvif ? <source srcSet={thumbAvif} type="image/avif" /> : null}
      {thumbWebp ? <source srcSet={thumbWebp} type="image/webp" /> : null}
      <img
        src={full}
        alt={alt}
        className={faceClasses(className, withRing)}
        referrerPolicy="no-referrer"
        loading={priority ? 'eager' : undefined}
        fetchPriority={priority ? 'high' : undefined}
        onError={() => setFailedSrc(src)}
      />
    </picture>
  ) : (
    <img
      src={full}
      alt={alt}
      className={faceClasses(className, withRing)}
      style={transitionStyle}
      referrerPolicy="no-referrer"
      loading={priority ? 'eager' : undefined}
      fetchPriority={priority ? 'high' : undefined}
      onError={() => setFailedSrc(src)}
    />
  );
  return wrapStoryRing(ring, face, className);
}
