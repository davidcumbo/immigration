/**
 * Paints a composed story — a background plus the author's text blocks — into a 9:16 image
 * blob. This is what the story composer uploads whenever the author wrote on the story.
 *
 * Three backgrounds, matching what the composer can show behind the text:
 *   photo    — the author's own picture (an object URL), `contain`-fitted inside the card
 *              (full image visible; leftover bands are a frosted reflection — owner 2026-12-04);
 *   canvas   — a photo from the static Canvas library, `cover`-fitted with its build-time scrim;
 *   gradient — a legacy preset (storyBackgrounds.ts), the "clean" choice in the picker.
 *
 * The text itself is drawn by storyOverlay.ts — the same code that draws it on the editor's
 * frame — so the posted picture is what the author saw. Kept apart from storyBackgrounds.ts,
 * which stays the permanent compatibility layer for gradient-only text stories.
 */
import { resolveCanvasUrl } from './catalog';
import { paintStoryGradient, type StoryBackground } from '../storyBackgrounds';
import { paintStoryTextOverlays, type StoryTextOverlay } from '../storyOverlay';
import type { CanvasBackground } from './types';

export type StoryCompositionBackground =
  | { kind: 'photo'; src: string }
  | { kind: 'canvas'; entry: CanvasBackground }
  | { kind: 'gradient'; background: StoryBackground };

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`failed to load ${src}`));
    img.src = src;
  });
}

/** `cover`-fits `img` into the canvas: fills the frame, cropping the longer side. */
function drawCover(context: CanvasRenderingContext2D, img: HTMLImageElement, width: number, height: number) {
  const scale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
  const drawWidth = img.naturalWidth * scale;
  const drawHeight = img.naturalHeight * scale;
  context.drawImage(img, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
}

/**
 * `contain`-fits `img` into the canvas: the whole picture stays visible inside the card.
 * Used for author photos so text near the edges is never cropped (owner 2026-12-04).
 * Does not enlarge past 1× — a small original stays its size.
 */
export function drawContain(
  context: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number,
) {
  const naturalW = Math.max(1, img.naturalWidth);
  const naturalH = Math.max(1, img.naturalHeight);
  const scale = Math.min(1, width / naturalW, height / naturalH);
  const drawWidth = naturalW * scale;
  const drawHeight = naturalH * scale;
  context.drawImage(img, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
}

/**
 * Author photo into the story card: frosted reflection fills leftover bands, then the
 * sharp photo is contain-fitted without upscaling (same look as the live editor/viewer).
 */
export function drawReflectiveContain(
  context: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number,
) {
  context.save();
  context.filter = 'blur(48px) brightness(0.72) saturate(1.5)';
  drawCover(context, img, width, height);
  context.restore();
  context.fillStyle = 'rgba(0, 0, 0, 0.3)';
  context.fillRect(0, 0, width, height);
  drawContain(context, img, width, height);
}

/**
 * The Canvas library's scrim, for photos the build flagged as neither clearly dark nor clearly
 * bright (see textThemeFromLuminance in scripts/canvas/lib.mjs). The editor draws the same
 * gradient in CSS: transparent at 55% of the height, 55% black at the bottom.
 */
function paintCanvasScrim(context: CanvasRenderingContext2D, width: number, height: number) {
  const gradient = context.createLinearGradient(0, height * 0.55, 0, height);
  gradient.addColorStop(0, 'rgba(0,0,0,0)');
  gradient.addColorStop(1, 'rgba(0,0,0,0.55)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
}

export async function renderStoryCompositionToBlob(
  background: StoryCompositionBackground,
  overlays: StoryTextOverlay[],
  options: { width?: number; quality?: number } = {}
): Promise<Blob | null> {
  const { width = 1080, quality = 0.9 } = options;
  const height = Math.round((width * 16) / 9);

  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;

    // Black under everything: a photo that fails to decode (0×0) never posts as transparent
    // pixels (JPEG would invent a colour). Reflective contain covers the letterbox bands.
    context.fillStyle = '#000000';
    context.fillRect(0, 0, width, height);

    if (background.kind === 'photo') {
      drawReflectiveContain(context, await loadImage(background.src), width, height);
    } else if (background.kind === 'canvas') {
      // `full`, not `preview`: the export is 1080px wide and preview tops out at 960.
      // Library plates are authored for the 9:16 card — cover keeps them edge-to-edge.
      drawCover(context, await loadImage(resolveCanvasUrl(background.entry, 'full')), width, height);
      if (background.entry.overlay === 'subtle-dark') paintCanvasScrim(context, width, height);
    } else {
      paintStoryGradient(context, background.background, width, height);
    }

    paintStoryTextOverlays(context, overlays, width, height);

    const encode = (type: string): Promise<Blob | null> =>
      new Promise((resolve) => {
        try {
          canvas.toBlob((blob) => resolve(blob), type, quality);
        } catch {
          resolve(null);
        }
      });

    // Safari ignores a WebP request and hands back PNG — check the type, never assume it.
    const webp = await encode('image/webp');
    if (webp && webp.type === 'image/webp') return webp;
    return await encode('image/jpeg');
  } catch (err) {
    console.error('renderStoryCompositionToBlob failed', err);
    return null;
  }
}
