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

/**
 * Letterbox edge-mirror look — DOM CSS blur at story-card CSS pixels.
 * Canvas export scales this up (see `storyMirrorExportBlurPx`) so a 1080-wide bake
 * still reads as soft as the live editor after the phone shrinks it.
 */
export const STORY_LETTERBOX_MIRROR = {
  blurPx: 28,
  brightness: 0.78,
  saturate: 1.25,
} as const;

/** Pillarbox / fallback cover wash (DOM + canvas). */
export const STORY_PILLARBOX_WASH = {
  blurPx: 48,
  brightness: 0.62,
  saturate: 1.25,
  veil: 'rgba(0, 0, 0, 0.3)',
} as const;

/** CSS width the live story card is authored against (phone column). */
export const STORY_MIRROR_EXPORT_CSS_WIDTH = 390;

/** Canvas blur that matches `cssBlurPx` once the export is shown at `cssWidth`. */
export function storyMirrorExportBlurPx(
  cssBlurPx: number,
  exportWidth: number,
  cssWidth: number = STORY_MIRROR_EXPORT_CSS_WIDTH,
): number {
  if (!(cssBlurPx > 0 && exportWidth > 0 && cssWidth > 0)) return Math.max(0, cssBlurPx);
  return Math.max(1, Math.round(cssBlurPx * (exportWidth / cssWidth)));
}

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
    const exportBlur = storyMirrorExportBlurPx(blurPx, width);
    const filter = `blur(${exportBlur}px) brightness(${brightness}) saturate(${saturate})`;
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
  const exportBlur = storyMirrorExportBlurPx(blurPx, width);
  context.save();
  context.filter = `blur(${exportBlur}px) brightness(${brightness}) saturate(${saturate})`;
  drawCover(context, img, width, height);
  context.restore();
  context.fillStyle = veil;
  context.fillRect(0, 0, width, height);
}
