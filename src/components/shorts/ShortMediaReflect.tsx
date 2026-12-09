import React from 'react';
import { mediaSrc } from '../../lib/platform';
import { cn } from '../../lib/utils';

const WASH =
  'pointer-events-none absolute inset-0 h-full w-full scale-[1.35] object-cover blur-2xl brightness-[0.72] saturate-150';
const FROST =
  'pointer-events-none absolute inset-0 bg-black/30 backdrop-blur-md backdrop-saturate-150';

/**
 * Frosted wash of a Short's poster that fills leftover bands when the clip is fitted
 * with `contain` and never upscaled (owner 2026-12-04). Same idea as feed
 * `ReflectivePhoto` — never a black letterbox and never a crop of the sharp layer.
 */
export function ShortMediaReflectWash({ src }: { src: string }) {
  const safe = mediaSrc(src);
  if (!safe) return null;
  return (
    <>
      <img
        src={safe}
        alt=""
        aria-hidden="true"
        decoding="async"
        draggable={false}
        data-testid="short-reflect-wash"
        className={WASH}
      />
      <div className={FROST} aria-hidden="true" />
    </>
  );
}

/**
 * Composer / Ads preview: reflective wash + sharp media that keeps natural size.
 */
export function ShortMediaReflect({
  src,
  sharpClassName,
  as = 'img',
  videoRef,
  videoProps,
}: {
  src: string;
  sharpClassName: string;
  as?: 'img' | 'video';
  videoRef?: React.Ref<HTMLVideoElement>;
  videoProps?: React.VideoHTMLAttributes<HTMLVideoElement>;
}) {
  const safe = mediaSrc(src);
  if (!safe) return null;

  if (as === 'video') {
    return (
      <>
        <video
          src={safe}
          aria-hidden="true"
          muted
          playsInline
          loop
          autoPlay
          preload="metadata"
          data-testid="short-reflect-wash"
          className={WASH}
        />
        <div className={FROST} aria-hidden="true" />
        <video
          ref={videoRef}
          src={safe}
          // z only — twMerge of `relative` would drop `absolute` from shortFitMediaClass
          // (same Safari poster/composer bug ShortPlayer already locked).
          className={cn(sharpClassName, 'z-[1]')}
          {...videoProps}
        />
      </>
    );
  }

  return (
    <>
      <ShortMediaReflectWash src={safe} />
      <img
        src={safe}
        alt=""
        aria-hidden="true"
        decoding="async"
        draggable={false}
        className={cn(sharpClassName, 'z-[1]')}
      />
    </>
  );
}
