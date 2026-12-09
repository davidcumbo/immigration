import {
  type CSSProperties,
  type Ref,
  type VideoHTMLAttributes,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { mediaSrc } from '../../lib/platform';
import { containedMediaLayout, type ContainedMediaLayout } from './ReflectiveMediaWash';

/**
 * Sharp story photo/video sized with **explicit pixels** from `containedMediaLayout`.
 *
 * Safari iOS still collapses `absolute inset-0 h-full w-full object-contain` inside the
 * story cube (`will-change-transform` + `backface-visibility: hidden`): landscape media
 * becomes a thin strip (or invisible) while the letterbox wash — which already uses
 * pixel boxes — keeps painting. Pixel left/top/width/height matches the wash and stays
 * visible on WebKit.
 */
export function storySharpBoxStyle(layout: ContainedMediaLayout | null): CSSProperties {
  if (!layout || !(layout.width > 0 && layout.height > 0)) {
    return {
      position: 'absolute',
      inset: 0,
      width: '100%',
      height: '100%',
      opacity: 0,
      zIndex: 1,
    };
  }
  return {
    position: 'absolute',
    left: layout.left,
    top: layout.top,
    width: layout.width,
    height: layout.height,
    zIndex: 1,
  };
}

function useStorySharpLayout(src: string | null | undefined) {
  const safe = mediaSrc(typeof src === 'string' ? src : null);
  const rootRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLImageElement>(null);
  const [layout, setLayout] = useState<ContainedMediaLayout | null>(null);

  useLayoutEffect(() => {
    if (!safe) {
      setLayout(null);
      return;
    }
    const root = rootRef.current;
    if (!root) return;

    let cancelled = false;
    let mediaW = 0;
    let mediaH = 0;

    const measure = () => {
      if (cancelled) return;
      const boxW = root.clientWidth;
      const boxH = root.clientHeight;
      if (!(boxW > 0 && boxH > 0 && mediaW > 0 && mediaH > 0)) {
        setLayout(null);
        return;
      }
      setLayout(containedMediaLayout(boxW, boxH, mediaW, mediaH));
    };

    const applyNaturalSize = (w: number, h: number) => {
      mediaW = w;
      mediaH = h;
      measure();
    };

    const probe = probeRef.current;
    if (probe?.complete && probe.naturalWidth > 0) {
      applyNaturalSize(probe.naturalWidth, probe.naturalHeight);
    }

    const onLoad = () => {
      const img = probeRef.current;
      if (!img || img.naturalWidth <= 0) return;
      applyNaturalSize(img.naturalWidth, img.naturalHeight);
    };
    probe?.addEventListener('load', onLoad);

    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(root);

    return () => {
      cancelled = true;
      probe?.removeEventListener('load', onLoad);
      ro?.disconnect();
    };
  }, [safe]);

  return { layout, rootRef, probeRef, safe };
}

type ImgProps = {
  src: string | null | undefined;
  alt: string;
  className?: string;
};

/** Story viewer / ads / publicity sharp photo — pixel box, never CSS object-contain fill. */
export function StorySharpImage({ src, alt, className }: ImgProps) {
  const { layout, rootRef, probeRef, safe } = useStorySharpLayout(src);
  if (!safe) return null;
  return (
    <div ref={rootRef} className="pointer-events-none absolute inset-0 z-[1]">
      <img
        ref={probeRef}
        src={safe}
        alt=""
        decoding="async"
        draggable={false}
        referrerPolicy="no-referrer"
        className="pointer-events-none absolute h-px w-px opacity-0"
        aria-hidden="true"
      />
      <img
        src={safe}
        alt={alt}
        decoding="async"
        draggable={false}
        referrerPolicy="no-referrer"
        data-testid="story-sharp-media"
        className={className}
        style={storySharpBoxStyle(layout)}
      />
    </div>
  );
}

type VideoProps = {
  src: string | null | undefined;
  /** Poster / wash source for aspect probe (video may not have metadata yet). */
  probeSrc?: string | null;
  alt: string;
  className?: string;
  videoRef?: Ref<HTMLVideoElement>;
  videoProps?: VideoHTMLAttributes<HTMLVideoElement>;
};

/** Story video (or editor preview) sharp layer — same pixel box as the photo path. */
export function StorySharpVideo({
  src,
  probeSrc,
  alt,
  className,
  videoRef,
  videoProps,
}: VideoProps) {
  // Keep the prepared name `safe` (from useStorySharpLayout → mediaSrc) so
  // platformUrls.test.ts sees a mediaSrc-prepared binding on the probe <img>.
  const { layout, rootRef, probeRef, safe } = useStorySharpLayout(probeSrc || src);
  const playSafe = mediaSrc(typeof src === 'string' ? src : null);
  if (!playSafe) return null;
  const box = storySharpBoxStyle(layout);
  return (
    <div ref={rootRef} className="pointer-events-none absolute inset-0 z-[1]">
      {safe ? (
        <img
          ref={probeRef}
          src={safe}
          alt=""
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute h-px w-px opacity-0"
          aria-hidden="true"
        />
      ) : null}
      <video
        ref={videoRef}
        src={playSafe}
        aria-label={alt}
        data-testid="story-sharp-media"
        className={className}
        style={{ ...box, pointerEvents: 'auto' }}
        {...videoProps}
      />
    </div>
  );
}
