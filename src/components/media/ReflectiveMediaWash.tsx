import { useLayoutEffect, useRef, useState } from 'react';
import { mediaSrc } from '../../lib/platform';

/** Contained media box inside a frame (same math as CSS `object-fit: contain`, centred). */
export type ContainedMediaLayout = {
  left: number;
  top: number;
  width: number;
  height: number;
  /** True when leftover bands sit above and below the media (not left/right). */
  letterbox: boolean;
};

/**
 * Where `object-contain` would place a media box of `mediaW`×`mediaH` inside `boxW`×`boxH`.
 * Letterbox = relative media wider than the frame → gaps on top and bottom only.
 */
export function containedMediaLayout(
  boxW: number,
  boxH: number,
  mediaW: number,
  mediaH: number,
): ContainedMediaLayout {
  if (!(boxW > 0 && boxH > 0 && mediaW > 0 && mediaH > 0)) {
    return { left: 0, top: 0, width: 0, height: 0, letterbox: false };
  }
  const boxRatio = boxW / boxH;
  const mediaRatio = mediaW / mediaH;
  if (mediaRatio > boxRatio) {
    const width = boxW;
    const height = boxW / mediaRatio;
    const top = (boxH - height) / 2;
    return {
      left: 0,
      top,
      width,
      height,
      // Sub-pixel gaps do not count as room to mirror into.
      letterbox: boxH - height > 1,
    };
  }
  const height = boxH;
  const width = boxH * mediaRatio;
  const left = (boxW - width) / 2;
  return { left, top: 0, width, height, letterbox: false };
}

type WashLayout = ContainedMediaLayout & { boxW: number; boxH: number };

/**
 * Fills leftover bands when media is fitted with `contain` and never upscaled past natural
 * size (stories card, Shorts canvas, feed photos).
 *
 * When the frame leaves space above and below the image (letterbox), the bands are a
 * vertical mirror of the near edge — the top of the photo flipped up, the bottom flipped
 * down — with a heavy blur, matching the owner's story reference. Mirroring does not run
 * for side gutters (pillarbox) or an exact fit.
 *
 * Always the bottom layer of its frame (`z-0`, clipped): the sharp media and every chrome
 * row (avatar, name, captions, actions) must paint above it — never the other way around.
 */
export function ReflectiveMediaWash({ src }: { src: string | null | undefined }) {
  const safe = mediaSrc(typeof src === 'string' ? src : null);
  const rootRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLImageElement>(null);
  const [layout, setLayout] = useState<WashLayout | null>(null);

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
      const next = containedMediaLayout(boxW, boxH, mediaW, mediaH);
      setLayout({ ...next, boxW, boxH });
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

  if (!safe) return null;

  const letterbox = layout?.letterbox === true;
  const topGap = letterbox && layout ? layout.top : 0;
  const bottomGap = letterbox && layout ? Math.max(0, layout.boxH - layout.top - layout.height) : 0;

  return (
    <div
      ref={rootRef}
      className="pointer-events-none absolute inset-0 z-0 isolate overflow-hidden"
      aria-hidden="true"
      data-testid="reflective-media-wash-root"
      data-letterbox={letterbox ? 'true' : 'false'}
    >
      {/* Natural-size probe only — drives letterbox math; never painted. */}
      <img
        ref={probeRef}
        src={safe}
        alt=""
        decoding="async"
        draggable={false}
        referrerPolicy="no-referrer"
        className="pointer-events-none absolute h-px w-px opacity-0"
      />

      {letterbox && layout && topGap > 0 ? (
        <div
          className="pointer-events-none absolute inset-x-0 top-0 overflow-hidden"
          style={{ height: topGap }}
          data-testid="reflective-media-wash-top"
        >
          {/* Flipped about the top seam of the contained photo: top edge → up into the gap. */}
          <img
            src={safe}
            alt=""
            decoding="async"
            draggable={false}
            referrerPolicy="no-referrer"
            data-testid="reflective-media-wash"
            // Lighter blur than the cover wash: the reference keeps upside-down edge lettering readable.
            className="pointer-events-none absolute max-w-none origin-top brightness-[0.82] saturate-125 blur-[12px]"
            style={{
              left: layout.left,
              top: layout.top,
              width: layout.width,
              height: layout.height,
              transform: 'scaleY(-1)',
            }}
          />
        </div>
      ) : null}

      {letterbox && layout && bottomGap > 0 ? (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 overflow-hidden"
          style={{ height: bottomGap }}
          data-testid="reflective-media-wash-bottom"
        >
          {/* Flipped about the bottom seam: bottom edge → down into the gap. */}
          <img
            src={safe}
            alt=""
            decoding="async"
            draggable={false}
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute max-w-none origin-bottom brightness-[0.82] saturate-125 blur-[12px]"
            style={{
              left: layout.left,
              // Same box as the sharp media; origin-bottom + scaleY(-1) folds it below the seam.
              bottom: bottomGap,
              width: layout.width,
              height: layout.height,
              transform: 'scaleY(-1)',
            }}
          />
        </div>
      ) : null}

      {/* Pillarbox / unknown size: frosted cover fill (no vertical mirror). */}
      {!letterbox ? (
        <>
          <img
            src={safe}
            alt=""
            decoding="async"
            draggable={false}
            referrerPolicy="no-referrer"
            data-testid="reflective-media-wash"
            className="pointer-events-none absolute -inset-[12%] h-[124%] w-[124%] max-w-none object-cover brightness-[0.62] saturate-125 blur-[48px]"
          />
          <div
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/20 via-black/10 to-black/60"
            aria-hidden="true"
          />
        </>
      ) : null}
    </div>
  );
}
