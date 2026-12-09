/**
 * Single story reflective-mirror system — editor, viewer and publish export.
 *
 * Leftover bands when media is contain-fitted (never upscaled past natural size):
 * - letterbox (gaps top/bottom only) → vertical edge mirrors (`scaleY(-1)`) + light blur
 * - pillarbox / unknown / all-around gaps → frosted cover wash (no vertical mirror)
 *
 * DOM: `ReflectiveMediaWash`. Canvas: `paintStoryReflectiveWash` then `drawContain`.
 */

import { containedMediaLayout } from './ReflectiveMediaWash';

/** Letterbox edge-mirror look — must stay identical in DOM wash and canvas export. */
export const STORY_LETTERBOX_MIRROR = {
  blurPx: 12,
  brightness: 0.82,
  saturate: 1.25,
} as const;

/** Pillarbox / fallback cover wash (DOM + canvas). */
export const STORY_PILLARBOX_WASH = {
  blurPx: 48,
  brightness: 0.62,
  saturate: 1.25,
  veil: 'rgba(0, 0, 0, 0.3)',
} as const;

function drawCover(
  context: CanvasRenderingContext2D,
  img: CanvasImageSource & { naturalWidth: number; naturalHeight: number },
  width: number,
  height: number,
) {
  const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
  const drawWidth = img.naturalWidth * scale;
  const drawHeight = img.naturalHeight * scale;
  context.drawImage(img, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
}

/**
 * Paints only the reflective wash (not the sharp photo) using the same letterbox /
 * pillarbox rules as `ReflectiveMediaWash`.
 */
export function paintStoryReflectiveWash(
  context: CanvasRenderingContext2D,
  img: CanvasImageSource & { naturalWidth: number; naturalHeight: number },
  width: number,
  height: number,
) {
  const layout = containedMediaLayout(width, height, img.naturalWidth, img.naturalHeight);
  if (layout.letterbox && layout.height > 0) {
    const { blurPx, brightness, saturate } = STORY_LETTERBOX_MIRROR;
    const filter = `blur(${blurPx}px) brightness(${brightness}) saturate(${saturate})`;
    const topGap = layout.top;
    const bottomGap = Math.max(0, height - layout.top - layout.height);

    if (topGap > 1) {
      context.save();
      context.beginPath();
      context.rect(0, 0, width, topGap);
      context.clip();
      context.translate(0, layout.top);
      context.scale(1, -1);
      context.translate(0, -layout.top);
      context.filter = filter;
      context.drawImage(img, layout.left, layout.top, layout.width, layout.height);
      context.restore();
    }

    if (bottomGap > 1) {
      const seam = layout.top + layout.height;
      context.save();
      context.beginPath();
      context.rect(0, seam, width, bottomGap);
      context.clip();
      context.translate(0, seam);
      context.scale(1, -1);
      context.translate(0, -seam);
      context.filter = filter;
      context.drawImage(img, layout.left, layout.top, layout.width, layout.height);
      context.restore();
    }
    return;
  }

  const { blurPx, brightness, saturate, veil } = STORY_PILLARBOX_WASH;
  context.save();
  context.filter = `blur(${blurPx}px) brightness(${brightness}) saturate(${saturate})`;
  drawCover(context, img, width, height);
  context.restore();
  context.fillStyle = veil;
  context.fillRect(0, 0, width, height);
}
