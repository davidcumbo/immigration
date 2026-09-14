/**
 * Paints a Canvas photo background + text into a 9:16 canvas and returns it as an image
 * blob — the photo-background sibling of storyBackgrounds.ts's renderStoryTextToBlob.
 *
 * Kept as a separate module rather than folded into storyBackgrounds.ts: that file is
 * deliberately gradient-only now (the permanent legacy-compatibility layer for stories
 * published before the Canvas photo library existed — see its own header comment and
 * isLegacyStoryGradientId). This module reuses its text-layout primitives (wrapLines,
 * storyTextScale, STORY_FONT_STACK) so a caption lays out pixel-identically either way,
 * without duplicating that logic.
 */
import { resolveCanvasUrl } from './catalog';
import { wrapLines, storyTextScale, STORY_FONT_STACK } from '../storyBackgrounds';
import type { CanvasBackground } from './types';

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`failed to load ${src}`));
    img.src = src;
  });
}

/** `cover`-fits `img` into the canvas: fills the frame, cropping the longer side. */
function drawCover(context: CanvasRenderingContext2D, img: HTMLImageElement, width: number, height: number) {
  const scale = Math.max(width / img.width, height / img.height);
  const drawWidth = img.width * scale;
  const drawHeight = img.height * scale;
  const dx = (width - drawWidth) / 2;
  const dy = (height - drawHeight) / 2;
  context.drawImage(img, dx, dy, drawWidth, drawHeight);
}

export async function renderStoryPhotoTextToBlob(
  text: string,
  entry: CanvasBackground,
  options: { width?: number; quality?: number } = {}
): Promise<Blob | null> {
  const { width = 1080, quality = 0.9 } = options;
  const height = Math.round((width * 16) / 9);

  try {
    const img = await loadImage(resolveCanvasUrl(entry, 'preview'));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return null;

    drawCover(context, img, width, height);

    // A subtle scrim only where the build-time luminance analysis flagged the photo as
    // not confidently dark or bright either way — see textThemeFromLuminance in
    // scripts/canvas/lib.mjs. Most photos get none: the library stays visually premium.
    if (entry.overlay === 'subtle-dark') {
      const gradient = context.createLinearGradient(0, height * 0.55, 0, height);
      gradient.addColorStop(0, 'rgba(0,0,0,0)');
      gradient.addColorStop(1, 'rgba(0,0,0,0.55)');
      context.fillStyle = gradient;
      context.fillRect(0, 0, width, height);
    }

    const trimmed = text.trim();
    if (trimmed) {
      const maxWidth = width * 0.82;
      let fontSize = Math.round(width * storyTextScale(trimmed));
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      // entry.textTheme "light" means the photo is dark -> light (white) text reads best.
      context.fillStyle = entry.textTheme === 'light' ? '#FFFFFF' : '#111111';
      context.shadowColor = entry.textTheme === 'light' ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.55)';
      context.shadowBlur = width * 0.01;

      let lines: string[] = [];
      for (let attempt = 0; attempt < 12; attempt++) {
        context.font = STORY_FONT_STACK.replace('{size}', String(fontSize));
        lines = wrapLines(context, trimmed, maxWidth);
        if (lines.length * fontSize * 1.28 <= height * 0.78) break;
        fontSize = Math.round(fontSize * 0.88);
      }

      const cx = width / 2;
      const cy = height / 2;
      const lineHeight = fontSize * 1.28;
      const startY = cy - ((lines.length - 1) * lineHeight) / 2;
      lines.forEach((line, index) => {
        context.fillText(line, cx, startY + index * lineHeight, maxWidth);
      });
      context.shadowBlur = 0;
    }

    const encode = (type: string): Promise<Blob | null> =>
      new Promise((resolve) => {
        try {
          canvas.toBlob((blob) => resolve(blob), type, quality);
        } catch {
          resolve(null);
        }
      });

    const webp = await encode('image/webp');
    if (webp && webp.type === 'image/webp') return webp;
    return await encode('image/jpeg');
  } catch {
    return null;
  }
}
