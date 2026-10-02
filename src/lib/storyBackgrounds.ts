/**
 * Text stories — the background presets, and the one renderer that draws them.
 *
 * A text story is the third kind of story, alongside photo and video: a short message on a
 * coloured background, the way Facebook status backgrounds work.
 *
 * WHY A FIXED ALLOWLIST, NOT A COLOUR THE CLIENT SENDS
 * The database stores only an `background_id`. It never stores CSS, a colour, or anything
 * else the browser composed — so no story can carry a value that reaches a `style`
 * attribute. An id nobody recognises falls back to the default rather than rendering
 * nothing, which also makes it safe to retire a preset later without breaking old stories.
 *
 * WHY EACH PRESET IS DATA RATHER THAN A CSS STRING
 * The same background has to be painted twice: as CSS in the DOM (the composer preview and
 * both story viewers) and into a CANVAS at post time, to produce the thumbnail image that
 * fills `turismo_posts.media_url`. Canvas cannot parse a CSS gradient string, so a preset
 * written as CSS would need a second, hand-kept copy for the canvas — two definitions that
 * drift the first time anyone edits one. Describing the gradient as data and deriving both
 * renderings from it keeps exactly one source of truth.
 *
 * ON GRADIENTS AND THE DESIGN SYSTEM
 * The platform's rule is flat surfaces, no gradients. That governs app CHROME — cards,
 * buttons, headers. A story background is CONTENT, the same slot a photo occupies, and is
 * drawn only inside the story's own frame. It never leaks into the surrounding UI.
 */

export interface StoryBackgroundStop {
  offset: number;
  color: string;
}

export interface StoryBackground {
  id: string;
  /** Angle in degrees, CSS convention (0 = to top, 180 = to bottom). Ignored when solid. */
  angle: number;
  stops: StoryBackgroundStop[];
  /** Text colour laid over it. Every preset is dark enough for white. */
  foreground: string;
}

/**
 * Deliberately a small, curated set. A long palette makes the picker a scrolling chore and
 * every extra preset is another thing to keep legible against white text.
 */
export const STORY_BACKGROUNDS: readonly StoryBackground[] = Object.freeze([
  { id: 'ink',      angle: 180, stops: [{ offset: 0, color: '#1F2430' }, { offset: 1, color: '#0B0D12' }], foreground: '#FFFFFF' },
  { id: 'ocean',    angle: 160, stops: [{ offset: 0, color: '#1D9BF0' }, { offset: 1, color: '#0B4F8A' }], foreground: '#FFFFFF' },
  { id: 'sunset',   angle: 160, stops: [{ offset: 0, color: '#FF8A3D' }, { offset: 1, color: '#D7263D' }], foreground: '#FFFFFF' },
  { id: 'violet',   angle: 160, stops: [{ offset: 0, color: '#8E5BEF' }, { offset: 1, color: '#3A1C9B' }], foreground: '#FFFFFF' },
  { id: 'forest',   angle: 160, stops: [{ offset: 0, color: '#2FBF71' }, { offset: 1, color: '#0F5132' }], foreground: '#FFFFFF' },
  { id: 'rose',     angle: 160, stops: [{ offset: 0, color: '#FF6FA5' }, { offset: 1, color: '#A31D5B' }], foreground: '#FFFFFF' },
  { id: 'sand',     angle: 160, stops: [{ offset: 0, color: '#C8912F' }, { offset: 1, color: '#6E4A12' }], foreground: '#FFFFFF' },
  { id: 'teal',     angle: 160, stops: [{ offset: 0, color: '#17BEBB'  }, { offset: 1, color: '#0A5C5A' }], foreground: '#FFFFFF' },
  { id: 'plum',     angle: 160, stops: [{ offset: 0, color: '#6D2E68' }, { offset: 1, color: '#2B0F2A' }], foreground: '#FFFFFF' },
  { id: 'graphite', angle: 0,   stops: [{ offset: 0, color: '#3A3A3C' }, { offset: 1, color: '#3A3A3C' }], foreground: '#FFFFFF' },
]);

export const DEFAULT_STORY_BACKGROUND = STORY_BACKGROUNDS[0];

/** Resolves an id to a preset. An unknown or missing id degrades to the default. */
export function storyBackgroundById(id: string | null | undefined): StoryBackground {
  return STORY_BACKGROUNDS.find((background) => background.id === id) ?? DEFAULT_STORY_BACKGROUND;
}

/**
 * True for one of the 10 ids above. The Canvas picker (src/components/canvas/) replaced
 * this file as the source of NEW background choices — this module now exists purely so
 * stories published before that switch keep rendering their original flat-colour
 * gradient exactly as before. StoryText.tsx checks this first and only falls through to
 * the Canvas photo catalog for an id that isn't a legacy gradient.
 */
export function isLegacyStoryGradientId(id: string | null | undefined): boolean {
  return STORY_BACKGROUNDS.some((background) => background.id === id);
}

/** The preset as a CSS `background` value, for the DOM. */
export function storyBackgroundCss(background: StoryBackground): string {
  const stops = background.stops
    .map((stop) => `${stop.color} ${Math.round(stop.offset * 100)}%`)
    .join(', ');
  return `linear-gradient(${background.angle}deg, ${stops})`;
}

/**
 * How large the text should be for a given amount of it, as a fraction of the frame width.
 *
 * Facebook shrinks the type as a message grows, which is what keeps a two-word story
 * dramatic and a long one readable. Expressed relative to the frame so the DOM preview and
 * the canvas thumbnail agree at any size.
 */
export function storyTextScale(text: string): number {
  const length = text.trim().length;
  if (length <= 24) return 0.115;
  if (length <= 60) return 0.088;
  if (length <= 140) return 0.068;
  if (length <= 300) return 0.052;
  return 0.042;
}

/** The longest a text story may be. Matches the column's own truncation. */
export const STORY_TEXT_MAX_LENGTH = 2000;

/** Shared with src/lib/canvas/renderStoryCanvas.ts so a photo story's text lays out
 *  pixel-identically to a legacy gradient one. */
export const STORY_FONT_STACK = '600 {size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** Breaks `text` into lines that fit `maxWidth`, honouring the author's own line breaks.
 *  Exported for src/lib/canvas/renderStoryCanvas.ts — the one other place text gets
 *  painted onto a story canvas. */
export function wrapLines(
  context: CanvasRenderingContext2D, text: string, maxWidth: number
): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    if (paragraph.trim() === '') {
      lines.push('');
      continue;
    }
    let current = '';
    for (const word of paragraph.split(/\s+/)) {
      const candidate = current ? `${current} ${word}` : word;
      if (context.measureText(candidate).width <= maxWidth || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

/**
 * Fills a canvas with a preset. Shared with the story composer's export, which paints the same
 * dark default under a story's text when the author chose no photo background.
 */
export function paintStoryGradient(
  context: CanvasRenderingContext2D, background: StoryBackground, width: number, height: number
) {
  // CSS angles measure clockwise from "to top"; canvas gradients take two points. Convert
  // so the painted direction matches the preview exactly.
  const radians = ((background.angle - 90) * Math.PI) / 180;
  const half = Math.max(width, height);
  const cx = width / 2;
  const cy = height / 2;
  const gradient = context.createLinearGradient(
    cx - Math.cos(radians) * half / 2, cy - Math.sin(radians) * half / 2,
    cx + Math.cos(radians) * half / 2, cy + Math.sin(radians) * half / 2
  );
  for (const stop of background.stops) gradient.addColorStop(stop.offset, stop.color);
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
}

/**
 * Paints a text story into a 9:16 canvas and returns it as an image blob.
 *
 * This is what fills `media_url`. Every surface that shows a story as a thumbnail — the
 * coverflow strip, the /turismo grid, the feed card, the map pin — renders an <img>, and
 * giving a text story a real image means none of them needed changing. The viewers still
 * draw the text natively from `description` + `background_id`, so what the reader actually
 * opens is crisp at any size and selectable, not a picture of words.
 *
 * WebP first, JPEG second, and the format is VERIFIED rather than assumed — Safari ignores
 * a WebP request from toBlob and returns PNG. Same negotiation as the video poster; see
 * resumableUpload.ts for the full reasoning.
 */
export async function renderStoryTextToBlob(
  text: string,
  background: StoryBackground,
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

    paintStoryGradient(context, background, width, height);
    const cx = width / 2;
    const cy = height / 2;

    const trimmed = text.trim();
    if (trimmed) {
      const maxWidth = width * 0.82;
      let fontSize = Math.round(width * storyTextScale(trimmed));
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.fillStyle = background.foreground;

      // Shrink until the block fits vertically as well as horizontally. A story with many
      // short lines can overflow even at a size every individual line fits.
      let lines: string[] = [];
      for (let attempt = 0; attempt < 12; attempt++) {
        context.font = STORY_FONT_STACK.replace('{size}', String(fontSize));
        lines = wrapLines(context, trimmed, maxWidth);
        if (lines.length * fontSize * 1.28 <= height * 0.78) break;
        fontSize = Math.round(fontSize * 0.88);
      }

      const lineHeight = fontSize * 1.28;
      const startY = cy - ((lines.length - 1) * lineHeight) / 2;
      lines.forEach((line, index) => {
        context.fillText(line, cx, startY + index * lineHeight, maxWidth);
      });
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
