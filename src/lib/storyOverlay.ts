/**
 * Text written ON a story — the composer's "Aa" tool.
 *
 * The owner's reference is Instagram's story editor (screenshot, 2026-10-02): the author types
 * over the photo or the Canvas background, drags the words where they want them, pinches them
 * bigger or smaller, turns them, and picks a colour and a box style. What gets POSTED is a
 * picture — at publish time the text is painted into the 1080×1920 image itself, as Instagram
 * does — so `media_url` stays a real image and every surface that shows a story (coverflow,
 * /turismo grid, feed card, map pin, both viewers) needs no change at all. That invariant is
 * the one docs/story-media-lifecycle.md is built on.
 *
 * ONE GEOMETRY, THREE DRAWINGS
 * The same block is drawn while typing (DOM text over a canvas of line boxes), once placed on
 * the frame (a canvas), and into the posted image (a canvas). Every measurement below is in
 * em of the block's own font size, and all three go through `paintLineBoxes` /
 * `paintStoryText`, so what the author sees is what is posted, at any screen size.
 *
 * Positions are fractions of the 9:16 frame and the size is a fraction of its WIDTH — the
 * unit the export is painted in — so a phone, a desktop window and the 1080px image agree.
 *
 * COLOURS ARE A FIXED TABLE
 * The author picks from the palette below and nothing else; the overlay only ever carries the
 * palette's id. Brand rules (AGENTS.md): neutrals and the platform blue — no red, no yellow or
 * gold, nothing neon — and letters on the blue are black.
 */
import { STORY_FONT_STACK, wrapLines } from './storyBackgrounds';

export type StoryTextStyle = 'box' | 'soft' | 'plain';
export type StoryTextAlign = 'center' | 'left' | 'right';

export interface StoryTextColor {
  id: string;
  /** What the author picked: the box for `box`/`soft`, the letters themselves for `plain`. */
  fill: string;
  /** The letters on a box of that colour — whichever of black/white reads on it. */
  ink: string;
}

export const STORY_TEXT_COLORS: readonly StoryTextColor[] = Object.freeze([
  { id: 'black', fill: '#000000', ink: '#FFFFFF' },
  { id: 'white', fill: '#FFFFFF', ink: '#000000' },
  { id: 'blue', fill: '#1D9BF0', ink: '#000000' },
  { id: 'navy', fill: '#0B4F8A', ink: '#FFFFFF' },
  { id: 'slate', fill: '#818384', ink: '#000000' },
  { id: 'mist', fill: '#D7DADC', ink: '#000000' },
]);

/** The order the style button steps through. `box` first: the reference's own look. */
export const STORY_TEXT_STYLES: readonly StoryTextStyle[] = Object.freeze(['box', 'soft', 'plain']);
export const STORY_TEXT_ALIGNS: readonly StoryTextAlign[] = Object.freeze(['center', 'left', 'right']);

/** Line pitch, in em. */
export const STORY_TEXT_LINE_HEIGHT = 1.28;
/**
 * A box's inset around its words, in em — measured from the reference: one line sits in a box
 * 1.54em tall (the 1.28em line plus 0.13em above and below) with ~0.45em either side.
 */
export const STORY_TEXT_PAD_X = 0.42;
export const STORY_TEXT_PAD_Y = 0.13;
/** Corner radius of a box, in em (the reference's corners are ~0.15em). */
export const STORY_TEXT_RADIUS = 0.18;

/** Font size limits, as fractions of the frame width. The reference's line is ~0.072. */
export const STORY_TEXT_SIZE_MIN = 0.045;
export const STORY_TEXT_SIZE_MAX = 0.16;
export const STORY_TEXT_SIZE_DEFAULT = 0.075;
/** How wide a block may grow before its words wrap — box padding included — as a fraction of the frame. */
export const STORY_TEXT_MAX_WIDTH = 0.86;
export const STORY_TEXT_OVERLAY_MAX_LENGTH = 500;
export const STORY_TEXT_OVERLAY_MAX_COUNT = 12;

/** Within this distance of the frame's centre line a dragged block snaps onto it. */
export const STORY_TEXT_SNAP_DISTANCE = 0.012;
/** Within this angle of upright a turned block snaps upright. */
export const STORY_TEXT_SNAP_ANGLE = (4 * Math.PI) / 180;

const [FONT_WEIGHT, FONT_FAMILY] = STORY_FONT_STACK.split(' {size}px ');

/** The canvas font for a block — the same face the legacy text stories are painted in. */
export function storyTextCanvasFont(px: number): string {
  return `${FONT_WEIGHT} ${px}px ${FONT_FAMILY}`;
}

/** The same face as a CSS `font` value, line height included, for the DOM editor. */
export function storyTextCssFont(px: number): string {
  return `${FONT_WEIGHT} ${px}px/${STORY_TEXT_LINE_HEIGHT} ${FONT_FAMILY}`;
}

export interface StoryTextOverlay {
  id: string;
  text: string;
  /**
   * The words as they wrapped when the author finished typing. Frozen on purpose: pinching a
   * block scales it rather than re-flowing it (Instagram's behaviour), and the exported image
   * draws exactly these lines. Empty until the block has been laid out once.
   */
  lines: string[];
  /** Centre of the block, as fractions of the frame's width and height. */
  x: number;
  y: number;
  /** Font size, as a fraction of the frame width. */
  size: number;
  /** Radians, clockwise. */
  rotation: number;
  colorId: string;
  style: StoryTextStyle;
  align: StoryTextAlign;
}

let idCounter = 0;
function newOverlayId(): string {
  idCounter += 1;
  const random = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);
  return `t${idCounter}-${random}`;
}

export function createStoryTextOverlay(partial: Partial<StoryTextOverlay> = {}): StoryTextOverlay {
  return {
    id: newOverlayId(),
    text: '',
    lines: [],
    x: 0.5,
    y: 0.5,
    size: STORY_TEXT_SIZE_DEFAULT,
    rotation: 0,
    colorId: STORY_TEXT_COLORS[0].id,
    style: STORY_TEXT_STYLES[0],
    align: STORY_TEXT_ALIGNS[0],
    ...partial,
  };
}

export function storyTextColor(id: string | null | undefined): StoryTextColor {
  return STORY_TEXT_COLORS.find((color) => color.id === id) ?? STORY_TEXT_COLORS[0];
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function clampStoryTextSize(size: number): number {
  return clamp(size, STORY_TEXT_SIZE_MIN, STORY_TEXT_SIZE_MAX);
}

/** Folds any angle into (-π, π], so a block turned twice round is still a small number. */
export function normalizeStoryTextAngle(angle: number): number {
  if (!Number.isFinite(angle)) return 0;
  const turn = Math.PI * 2;
  let a = angle % turn;
  if (a <= -Math.PI) a += turn;
  if (a > Math.PI) a -= turn;
  return a;
}

/**
 * Brings an overlay back inside what the editor allows: size within its range, centre on the
 * frame, an angle in (-π, π], and a colour/style/alignment that exists. The overlay never leaves
 * the browser, but a single clamp in one place is cheaper than trusting every gesture handler.
 */
export function clampStoryTextOverlay(overlay: StoryTextOverlay): StoryTextOverlay {
  return {
    ...overlay,
    text: overlay.text.slice(0, STORY_TEXT_OVERLAY_MAX_LENGTH),
    x: clamp(overlay.x, 0, 1),
    y: clamp(overlay.y, 0, 1),
    size: clampStoryTextSize(overlay.size),
    rotation: normalizeStoryTextAngle(overlay.rotation),
    colorId: storyTextColor(overlay.colorId).id,
    style: STORY_TEXT_STYLES.includes(overlay.style) ? overlay.style : STORY_TEXT_STYLES[0],
    align: STORY_TEXT_ALIGNS.includes(overlay.align) ? overlay.align : STORY_TEXT_ALIGNS[0],
  };
}

export interface StoryTextSnap {
  x: number;
  y: number;
  rotation: number;
  /** Which centre guides to draw: the block sits exactly on that line. */
  guideX: boolean;
  guideY: boolean;
}

/** Instagram's centre guides: near the middle, a block clicks onto it and a line shows. */
export function snapStoryTextPosition(x: number, y: number, rotation: number): StoryTextSnap {
  const guideX = Math.abs(x - 0.5) <= STORY_TEXT_SNAP_DISTANCE;
  const guideY = Math.abs(y - 0.5) <= STORY_TEXT_SNAP_DISTANCE;
  const angle = normalizeStoryTextAngle(rotation);
  return {
    x: guideX ? 0.5 : x,
    y: guideY ? 0.5 : y,
    rotation: Math.abs(angle) <= STORY_TEXT_SNAP_ANGLE ? 0 : angle,
    guideX,
    guideY,
  };
}

function hexToRgba(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export interface StoryTextPaint {
  /** The letters. */
  text: string;
  /** The line boxes behind them, or null for bare text. */
  box: string | null;
  /** A soft shadow under bare light letters, so they hold up on a bright photo. */
  shadow: boolean;
}

/**
 * The three styles, Instagram's: `box` — a solid box of the colour with legible letters on it
 * (the reference: black box, white words); `soft` — the same box at half strength; `plain` —
 * the letters in the colour, no box.
 */
export function storyTextPaint(overlay: Pick<StoryTextOverlay, 'colorId' | 'style'>): StoryTextPaint {
  const color = storyTextColor(overlay.colorId);
  if (overlay.style === 'plain') {
    return { text: color.fill, box: null, shadow: color.ink === '#000000' };
  }
  if (overlay.style === 'soft') {
    return { text: color.ink, box: hexToRgba(color.fill, 0.55), shadow: false };
  }
  return { text: color.ink, box: color.fill, shadow: false };
}

/** The CSS twin of the canvas shadow in `paintStoryText` (blur radius = canvas shadowBlur). */
export const STORY_TEXT_CSS_SHADOW = '0 0.03em 0.14em rgba(0, 0, 0, 0.38)';

export interface StoryLineExtent {
  left: number;
  right: number;
}

export interface StoryLineBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Turns each line's horizontal extent (where its words start and end, in block pixels) into the
 * box drawn behind it. Boxes touch exactly — line i ends where line i+1 begins — so a stack
 * reads as one shape; the first line gets the extra sliver above and the last the sliver
 * below. A blank line (an empty paragraph) has no box, as on Instagram.
 */
export function stackLineBoxes(extents: (StoryLineExtent | null)[], fontPx: number): (StoryLineBox | null)[] {
  const padX = STORY_TEXT_PAD_X * fontPx;
  const padY = STORY_TEXT_PAD_Y * fontPx;
  const lineHeight = STORY_TEXT_LINE_HEIGHT * fontPx;
  const last = extents.length - 1;
  return extents.map((extent, i) => {
    if (!extent) return null;
    return {
      left: extent.left - padX,
      right: extent.right + padX,
      top: i === 0 ? 0 : padY + i * lineHeight,
      bottom: padY + (i + 1) * lineHeight + (i === last ? padY : 0),
    };
  });
}

/** Which corners of each box are rounded: only those that stand out past a neighbour. */
export function lineBoxCornerRadii(
  boxes: (StoryLineBox | null)[],
  radius: number,
  tolerance = 1,
): ([number, number, number, number] | null)[] {
  return boxes.map((box, i) => {
    if (!box) return null;
    const above = boxes[i - 1] ?? null;
    const below = boxes[i + 1] ?? null;
    const tl = !above || box.left < above.left - tolerance ? radius : 0;
    const tr = !above || box.right > above.right + tolerance ? radius : 0;
    const br = !below || box.right > below.right + tolerance ? radius : 0;
    const bl = !below || box.left < below.left - tolerance ? radius : 0;
    return [tl, tr, br, bl];
  });
}

/** Adds a clockwise rounded rectangle with its own radius per corner (tl, tr, br, bl). */
function addRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radii: [number, number, number, number],
) {
  const max = Math.max(0, Math.min(w, h) / 2);
  const [tl, tr, br, bl] = radii.map((r) => Math.max(0, Math.min(r, max)));
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  if (tr) ctx.arcTo(x + w, y, x + w, y + tr, tr); else ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h - br);
  if (br) ctx.arcTo(x + w, y + h, x + w - br, y + h, br); else ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + bl, y + h);
  if (bl) ctx.arcTo(x, y + h, x, y + h - bl, bl); else ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + tl);
  if (tl) ctx.arcTo(x, y, x + tl, y, tl); else ctx.lineTo(x, y);
  ctx.closePath();
}

type FilletCorner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/**
 * The concave curve where a narrower line meets a wider neighbour — what makes a stack of
 * boxes read as one shape instead of a pile of bricks. `x`/`y` is the inner corner (the
 * narrower box's own corner); every subpath is wound clockwise, like the boxes, so the single
 * nonzero fill unions them without holes.
 */
function addFillet(ctx: CanvasRenderingContext2D, x: number, y: number, corner: FilletCorner, r: number) {
  if (r <= 0.25) return;
  if (corner === 'top-left') {
    ctx.moveTo(x - r, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + r);
    ctx.arc(x - r, y + r, r, 0, -Math.PI / 2, true);
  } else if (corner === 'top-right') {
    ctx.moveTo(x, y);
    ctx.lineTo(x + r, y);
    ctx.arc(x + r, y + r, r, -Math.PI / 2, -Math.PI, true);
  } else if (corner === 'bottom-left') {
    ctx.moveTo(x, y - r);
    ctx.lineTo(x, y);
    ctx.lineTo(x - r, y);
    ctx.arc(x - r, y - r, r, Math.PI / 2, 0, true);
  } else {
    ctx.moveTo(x, y - r);
    ctx.arc(x + r, y - r, r, Math.PI, Math.PI / 2, true);
    ctx.lineTo(x, y);
  }
  ctx.closePath();
}

/**
 * Paints a stack of line boxes as ONE filled path: no seams between lines, and a translucent
 * (`soft`) box is never darker where two lines meet.
 */
export function paintLineBoxes(
  ctx: CanvasRenderingContext2D,
  boxes: (StoryLineBox | null)[],
  radius: number,
  fill: string,
) {
  const radii = lineBoxCornerRadii(boxes, radius);
  ctx.beginPath();
  boxes.forEach((box, i) => {
    if (!box) return;
    addRoundRect(ctx, box.left, box.top, box.right - box.left, box.bottom - box.top, radii[i]!);
    const above = boxes[i - 1] ?? null;
    const below = boxes[i + 1] ?? null;
    const height = box.bottom - box.top;
    const fillet = (ledge: number, neighbour: StoryLineBox) =>
      Math.min(radius, ledge, height / 2, (neighbour.bottom - neighbour.top) / 2);
    if (above) {
      if (box.left > above.left + 1) addFillet(ctx, box.left, box.top, 'top-left', fillet(box.left - above.left, above));
      if (box.right < above.right - 1) addFillet(ctx, box.right, box.top, 'top-right', fillet(above.right - box.right, above));
    }
    if (below) {
      if (box.left > below.left + 1) addFillet(ctx, box.left, box.bottom, 'bottom-left', fillet(box.left - below.left, below));
      if (box.right < below.right - 1) addFillet(ctx, box.right, box.bottom, 'bottom-right', fillet(below.right - box.right, below));
    }
  });
  ctx.fillStyle = fill;
  ctx.fill('nonzero');
}

export interface StoryTextLayout {
  fontPx: number;
  lines: { text: string; width: number }[];
  /** Where each line's words sit, in block pixels (null for a blank line). */
  extents: (StoryLineExtent | null)[];
  boxes: (StoryLineBox | null)[];
  /** The whole block, padding included. */
  width: number;
  height: number;
  ascent: number;
  descent: number;
}

/** Where a line of `width` starts inside a block whose widest line is `textWidth`. */
function lineStart(align: StoryTextAlign, textWidth: number, width: number, padX: number): number {
  if (align === 'left') return padX;
  if (align === 'right') return padX + textWidth - width;
  return padX + (textWidth - width) / 2;
}

/**
 * Lays a block out at `fontPx` with the context's own measurements. The lines are the frozen
 * ones; a block that has none yet (never laid out in the editor) wraps its paragraphs at the
 * same maximum width the editor uses.
 */
export function layoutStoryText(
  ctx: CanvasRenderingContext2D,
  overlay: Pick<StoryTextOverlay, 'text' | 'lines' | 'size' | 'align'>,
  fontPx: number,
): StoryTextLayout {
  ctx.font = storyTextCanvasFont(fontPx);
  const padX = STORY_TEXT_PAD_X * fontPx;
  const padY = STORY_TEXT_PAD_Y * fontPx;
  const lineHeight = STORY_TEXT_LINE_HEIGHT * fontPx;
  let source = overlay.lines;
  if (source.length === 0) {
    const frameWidth = fontPx / Math.max(overlay.size, 1e-6);
    source = wrapLines(ctx, overlay.text, Math.max(1, STORY_TEXT_MAX_WIDTH * frameWidth - 2 * padX));
  }
  const lines = source.map((text) => ({ text, width: text ? ctx.measureText(text).width : 0 }));
  const textWidth = lines.reduce((max, line) => Math.max(max, line.width), 0);
  const extents = lines.map((line) => {
    if (!line.text) return null;
    const left = lineStart(overlay.align, textWidth, line.width, padX);
    return { left, right: left + line.width };
  });
  const metrics = ctx.measureText('Hg');
  // fontBoundingBox* is what CSS uses to centre a line in its line box; older engines lack it.
  const ascent = metrics.fontBoundingBoxAscent || fontPx * 0.93;
  const descent = metrics.fontBoundingBoxDescent || fontPx * 0.24;
  return {
    fontPx,
    lines,
    extents,
    boxes: stackLineBoxes(extents, fontPx),
    width: textWidth + 2 * padX,
    height: lines.length * lineHeight + 2 * padY,
    ascent,
    descent,
  };
}

/**
 * Draws a laid-out block with its top-left corner at the context's origin. The baseline sits
 * where CSS puts it — half the spare line height above the ascent — so the placed text lines
 * up with the DOM text it was typed in.
 */
export function paintStoryText(
  ctx: CanvasRenderingContext2D,
  layout: StoryTextLayout,
  overlay: Pick<StoryTextOverlay, 'colorId' | 'style'>,
) {
  const paint = storyTextPaint(overlay);
  const { fontPx } = layout;
  if (paint.box) paintLineBoxes(ctx, layout.boxes, STORY_TEXT_RADIUS * fontPx, paint.box);

  const padY = STORY_TEXT_PAD_Y * fontPx;
  const lineHeight = STORY_TEXT_LINE_HEIGHT * fontPx;
  const halfLeading = (lineHeight - (layout.ascent + layout.descent)) / 2;
  ctx.save();
  ctx.font = storyTextCanvasFont(fontPx);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = paint.text;
  if (paint.shadow) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
    ctx.shadowBlur = 0.14 * fontPx;
    ctx.shadowOffsetY = 0.03 * fontPx;
  }
  layout.lines.forEach((line, i) => {
    const extent = layout.extents[i];
    if (!extent || !line.text) return;
    ctx.fillText(line.text, extent.left, padY + i * lineHeight + halfLeading + layout.ascent);
  });
  ctx.restore();
}

/**
 * Paints every block onto a frame of `width`×`height` — the export's last step. Each block is
 * centred on its (x, y), turned about its own centre, at `size × width` pixels.
 */
export function paintStoryTextOverlays(
  ctx: CanvasRenderingContext2D,
  overlays: StoryTextOverlay[],
  width: number,
  height: number,
) {
  for (const overlay of overlays) {
    if (!overlay.text.trim()) continue;
    const layout = layoutStoryText(ctx, overlay, overlay.size * width);
    ctx.save();
    ctx.translate(overlay.x * width, overlay.y * height);
    ctx.rotate(overlay.rotation);
    ctx.translate(-layout.width / 2, -layout.height / 2);
    paintStoryText(ctx, layout, overlay);
    ctx.restore();
  }
}

/** True when there is something to paint: at least one block with words in it. */
export function hasStoryText(overlays: StoryTextOverlay[]): boolean {
  return overlays.some((overlay) => overlay.text.trim().length > 0);
}
