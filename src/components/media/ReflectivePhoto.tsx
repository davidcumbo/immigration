import { useEffect, useState, type CSSProperties } from 'react';
import { mediaSrc } from '../../lib/platform';
import {
  mediaCardAvifUrl,
  mediaCardWebpUrl,
  mediaFeedAvifUrl,
  mediaFeedWebpUrl,
  mediaMediumAvifUrl,
  mediaMediumWebpUrl,
  mediaThumbAvifUrl,
  mediaThumbWebpUrl,
} from '../../lib/mediaVariants';
import { cn } from '../../lib/utils';
import { BlurhashPlaceholder } from './BlurhashPlaceholder';
import { useDataSaver } from './HeldPhoto';

/**
 * Feed photo inside a fixed frame (e.g. 4:5): the image keeps its real aspect
 * (`object-contain`), and any leftover band is a frosted glass wash of the same
 * photo — never a black letterbox and never a crop of a short landscape.
 *
 * Delivery: BlurHash underpaint → feed sibling (w1080, or w400 when data saver is on).
 * The Worker stores AVIF when it can, otherwise WebP. A photo stored before those
 * sizes falls back to the older w800 or w150 sibling, then to the canonical file.
 * Speculative `<source>` tags are not used: a missing sibling 404 makes Chromium
 * error the whole `<picture>` without falling back to `<img src>` (2026-12-14).
 * An `<img onError>` can fall back.
 */
export function ReflectivePhoto({
  src,
  alt,
  className,
  eager = false,
  blurhash,
  transitionName,
}: {
  src: unknown;
  alt: string;
  className?: string;
  eager?: boolean;
  blurhash?: string | null;
  /** CSS view-transition-name for grid ↔ permalink morph (Phase 2). */
  transitionName?: string;
}) {
  const transitionStyle = transitionName
    ? ({ viewTransitionName: transitionName } as CSSProperties)
    : undefined;
  const saver = useDataSaver();
  const safe = mediaSrc(typeof src === 'string' ? src : null);
  const candidates = saver
    ? [mediaCardAvifUrl(safe), mediaCardWebpUrl(safe), mediaThumbAvifUrl(safe), mediaThumbWebpUrl(safe), safe]
    : [mediaFeedAvifUrl(safe), mediaFeedWebpUrl(safe), mediaMediumAvifUrl(safe), mediaMediumWebpUrl(safe), safe];
  const [opened, setOpened] = useState(false);
  const [step, setStep] = useState(0);
  useEffect(() => {
    setOpened(false);
    setStep(0);
  }, [safe, saver]);
  const display = mediaSrc(candidates[Math.min(step, candidates.length - 1)]) ?? safe;
  const fallBack = () => {
    setStep((current) => Math.min(current + 1, candidates.length - 1));
  };

  if (!safe || !display) return null;

  if (saver && !opened) {
    return (
      <button
        type="button"
        className={cn('relative overflow-hidden bg-surface', className)}
        style={transitionStyle}
        aria-label={alt}
        onClick={(event) => {
          event.stopPropagation();
          setOpened(true);
        }}
      >
        <BlurhashPlaceholder src={safe} hash={blurhash} />
      </button>
    );
  }

  const load = eager && !saver ? 'eager' as const : 'lazy' as const;
  const priority = eager && !saver ? 'high' as const : 'auto' as const;

  return (
    <div className={cn('relative overflow-hidden bg-black', className)} style={transitionStyle}>
      <BlurhashPlaceholder src={safe} hash={blurhash} />
      <img
        src={mediaSrc(display)}
        alt=""
        aria-hidden
        referrerPolicy="no-referrer"
        loading={load}
        decoding="async"
        onError={() => {
          if (step < candidates.length - 1) fallBack();
        }}
        className="pointer-events-none absolute inset-0 h-full w-full scale-[1.35] object-cover blur-2xl brightness-[0.72] saturate-150"
      />
      <div
        className="pointer-events-none absolute inset-0 bg-black/30 backdrop-blur-md backdrop-saturate-150"
        aria-hidden
      />
      {/* Width-first contain — same Safari-safe recipe as Shorts / mentoring TrackVideo. */}
      <img
        src={mediaSrc(display)}
        alt={alt}
        referrerPolicy="no-referrer"
        loading={load}
        fetchPriority={priority}
        decoding="async"
        onError={() => {
          if (step < candidates.length - 1) fallBack();
        }}
        className="pointer-events-none absolute inset-x-0 top-1/2 z-[1] h-auto max-h-full w-full -translate-y-1/2 object-contain"
      />
    </div>
  );
}
