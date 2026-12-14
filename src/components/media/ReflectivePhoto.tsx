import { useEffect, useState, type CSSProperties } from 'react';
import { mediaSrc } from '../../lib/platform';
import {
  isVariantCapableMedia,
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
 * Delivery: BlurHash underpaint → medium AVIF/WebP (same on-screen size / crop /
 * radius) → canonical full file as ultimate fallback. Design unchanged.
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
  const [opened, setOpened] = useState(false);
  const [mediumFailed, setMediumFailed] = useState(false);
  useEffect(() => {
    setOpened(false);
    setMediumFailed(false);
  }, [safe]);

  if (!safe) return null;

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
  const capable = isVariantCapableMedia(safe);
  const mediumAvif = !mediumFailed && capable ? mediaMediumAvifUrl(safe) : null;
  const mediumWebp = !mediumFailed && capable ? mediaMediumWebpUrl(safe) : null;
  const thumbAvif = capable ? mediaThumbAvifUrl(safe) : null;
  const thumbWebp = capable ? mediaThumbWebpUrl(safe) : null;
  const washSrc = mediaSrc(thumbWebp || thumbAvif || mediumWebp || mediumAvif || safe);
  const sharpSrc = mediaSrc(mediumFailed || !capable ? safe : (mediumWebp || mediumAvif || safe));

  return (
    <div className={cn('relative overflow-hidden bg-black', className)} style={transitionStyle}>
      <BlurhashPlaceholder src={safe} hash={blurhash} />
      <img
        src={washSrc}
        alt=""
        aria-hidden
        referrerPolicy="no-referrer"
        loading={load}
        decoding="async"
        className="pointer-events-none absolute inset-0 h-full w-full scale-[1.35] object-cover blur-2xl brightness-[0.72] saturate-150"
      />
      <div
        className="pointer-events-none absolute inset-0 bg-black/30 backdrop-blur-md backdrop-saturate-150"
        aria-hidden
      />
      {/* Width-first contain — same Safari-safe recipe as Shorts / mentoring TrackVideo. */}
      {mediumAvif || mediumWebp ? (
        <picture className="pointer-events-none absolute inset-x-0 top-1/2 z-[1] h-auto max-h-full w-full -translate-y-1/2">
          {mediumAvif ? <source srcSet={mediumAvif} type="image/avif" /> : null}
          {mediumWebp ? <source srcSet={mediumWebp} type="image/webp" /> : null}
          <img
            src={sharpSrc}
            alt={alt}
            referrerPolicy="no-referrer"
            loading={load}
            fetchPriority={priority}
            decoding="async"
            onError={() => setMediumFailed(true)}
            className="pointer-events-none h-auto max-h-full w-full object-contain"
          />
        </picture>
      ) : (
        <img
          src={safe}
          alt={alt}
          referrerPolicy="no-referrer"
          loading={load}
          fetchPriority={priority}
          decoding="async"
          className="pointer-events-none absolute inset-x-0 top-1/2 z-[1] h-auto max-h-full w-full -translate-y-1/2 object-contain"
        />
      )}
    </div>
  );
}
