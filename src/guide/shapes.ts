/**
 * The guide's speech bubbles, as SVG paths — the four shapes chosen from the owner's sheet of nine
 * (docs/guia-primeira-vez.md §2.1):
 *   pill   the wide, low one: one line next to a small control (the "+");
 *   card   the rounded rectangle: two lines, or a wide target;
 *   tile   the rounded square: a small target with more to say (publish);
 *   cloud  Panfilo.ai's alone: its "thought", with two small circles leading to the target.
 *
 * Every sub-path is drawn clockwise, so a union of them (the cloud's bumps over its core, a tail over
 * a body) fills without holes under the default non-zero rule. The same path clips the glass and draws
 * its edge, so the blur follows the cloud and the tail, never a rectangle behind them.
 */

export type GuideShape = 'pill' | 'card' | 'tile' | 'cloud';
/** Where the tail sits: under the body (the bubble is above its target) or over it. */
export type TailSide = 'down' | 'up';

type Cmd = [string, ...number[]];
const K = 0.5523; // a quarter circle as one cubic

/** How far the tail reaches past the body. */
export const TAIL: Record<GuideShape, number> = { pill: 11, card: 12, tile: 12, cloud: 22 };

function roundedRect(x: number, y: number, w: number, h: number, r: number): Cmd[] {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  const c = rr * K;
  return [
    ['M', x + rr, y], ['L', x + w - rr, y], ['C', x + w - rr + c, y, x + w, y + rr - c, x + w, y + rr],
    ['L', x + w, y + h - rr], ['C', x + w, y + h - rr + c, x + w - rr + c, y + h, x + w - rr, y + h],
    ['L', x + rr, y + h], ['C', x + rr - c, y + h, x, y + h - rr + c, x, y + h - rr],
    ['L', x, y + rr], ['C', x, y + rr - c, x + rr - c, y, x + rr, y], ['Z'],
  ];
}

function circle(cx: number, cy: number, r: number): Cmd[] {
  const c = r * K;
  return [
    ['M', cx + r, cy], ['C', cx + r, cy + c, cx + c, cy + r, cx, cy + r], ['C', cx - c, cy + r, cx - r, cy + c, cx - r, cy],
    ['C', cx - r, cy - c, cx - c, cy - r, cx, cy - r], ['C', cx + c, cy - r, cx + r, cy - c, cx + r, cy], ['Z'],
  ];
}

/** The curved, hooked tail of the reference sheet, leaving the body's bottom edge at `tx`. */
function tail(tx: number, h: number, t: number): Cmd[] {
  return [
    ['M', tx - 7, h - 10], ['L', tx + 11, h - 10], ['C', tx + 10, h + 2, tx + 5, h + t - 5, tx - 3, h + t],
    ['C', tx, h + t - 9, tx - 3, h + 1, tx - 7, h - 10], ['Z'],
  ];
}

const round = (n: number) => Math.round(n * 100) / 100;

/**
 * The dimmed screen with the target cut out: an SVG of the screen's size whose even-odd path is the
 * whole screen minus the rounded hole, for `mask-image`. A mask, not `clip-path`: Chromium blurs the
 * backdrop under a clipped hole all the same (seen on the Feed, 2026-11-07), and the target must stay
 * sharp.
 */
export function cutOutMask(screen: { width: number; height: number }, hole: { left: number; top: number; width: number; height: number; radius: number }): string {
  const w = Math.ceil(screen.width);
  const h = Math.ceil(screen.height);
  const outer: Cmd[] = [['M', 0, 0], ['L', w, 0], ['L', w, h], ['L', 0, h], ['Z']];
  const d = toPath([...outer, ...roundedRect(hole.left, hole.top, hole.width, hole.height, hole.radius)], null);
  // White, stretched to the layer. A default black fill is invisible under a luminance mask
  // (Firefox, Safari), so the blur never reached the rest of the platform. `none` stops a
  // "meet" fit from letterboxing a sharp strip along the edges when the box and the window differ.
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}' preserveAspectRatio='none'><path fill='white' fill-rule='evenodd' d='${d}'/></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

function toPath(cmds: Cmd[], flipHeight: number | null): string {
  const y = (v: number) => (flipHeight === null ? v : flipHeight - v);
  return cmds.map(([op, ...args]) => {
    if (op === 'Z') return 'Z';
    const parts: string[] = [op];
    for (let i = 0; i < args.length; i += 2) parts.push(`${round(args[i])} ${round(y(args[i + 1]))}`);
    return parts.join(' ');
  }).join(' ');
}

export function cornerRadius(shape: GuideShape, height: number): number {
  if (shape === 'pill') return height / 2;
  if (shape === 'card') return 18;
  if (shape === 'tile') return 22;
  return 0;
}

/**
 * The outline of a `width` × `height` body with its tail at `tx` (from the body's left edge), on
 * the `side` given. The whole drawing is `width` × (`height` + TAIL[shape]); with the tail up, the
 * body starts TAIL[shape] lower.
 */
export function bubblePath(shape: GuideShape, width: number, height: number, tx: number, side: TailSide): string {
  const t = TAIL[shape];
  const cmds: Cmd[] = [];
  if (shape === 'cloud') {
    cmds.push(...roundedRect(10, 10, width - 20, height - 20, Math.min(22, (height - 20) / 2)));
    const n = Math.max(3, Math.round((width - 44) / 30));
    const step = (width - 44) / (n - 1);
    for (let i = 0; i < n; i++) {
      const odd = i % 2 === 1;
      cmds.push(...circle(22 + i * step, 16 + (odd ? 1 : 0), odd ? 13 : 15.5));
      cmds.push(...circle(22 + i * step + (odd ? 4 : -2), height - 16 - (odd ? 1 : 0), odd ? 15 : 13));
    }
    const side = Math.min(height / 2 - 6, 19);
    cmds.push(...circle(side + 1, height / 2, side), ...circle(width - side - 1, height / 2, side));
    cmds.push(...circle(tx + 2, height + 7, 5.5), ...circle(tx - 4, height + 17, 3.4));
  } else {
    cmds.push(...roundedRect(0, 0, width, height, cornerRadius(shape, height)), ...tail(tx, height, t));
  }
  return toPath(cmds, side === 'up' ? height + t : null);
}

/** How close to a corner the tail may sit, so it always leaves a straight stretch of the edge. */
export function tailInset(shape: GuideShape, height: number): number {
  return shape === 'pill' ? height / 2 + 8 : shape === 'cloud' ? 30 : 28;
}

export interface Placement {
  left: number;
  top: number;
  side: TailSide;
  tx: number;
}

export interface Box { left: number; top: number; right: number; bottom: number; width: number; height: number }

/**
 * Where a bubble of `width` × `height` goes for a target: above or below it as `prefer` says when
 * there is room, otherwise the other way; centred on it, kept `margin` inside the viewport, its tail
 * pointing at the target's middle.
 *
 * When the focus sits in the lower half of what is on show, the card stays on the UPPER side
 * (the owner, 2026-11-09): a bottom control with `prefer: 'below'` used to park the text under the
 * ring, where a short phone or the browser chrome cut it off.
 */
export function placeBubble(
  shape: GuideShape, width: number, height: number, target: Box,
  viewport: { width: number; height: number; top: number; bottom: number; margin: number },
  prefer: 'above' | 'below', gap = 10,
): Placement {
  const total = height + TAIL[shape];
  const frameTop = viewport.top + viewport.margin;
  const frameBottom = viewport.height - viewport.bottom - viewport.margin;
  const roomAbove = target.top - gap - total >= frameTop;
  const roomBelow = target.bottom + gap + total <= frameBottom;
  const targetMid = target.top + target.height / 2;
  const focusLow = targetMid >= (frameTop + frameBottom) / 2;

  // side 'down' = card above the target (tail points down); 'up' = card below.
  let side: TailSide = (prefer === 'above' || focusLow) ? 'down' : 'up';
  if (side === 'down' && !roomAbove && roomBelow) side = 'up';
  else if (side === 'up' && !roomBelow && roomAbove) side = 'down';
  else if (!roomAbove && !roomBelow) {
    const abovePx = Math.max(0, target.top - frameTop);
    const belowPx = Math.max(0, frameBottom - target.bottom);
    side = abovePx >= belowPx ? 'down' : 'up';
  }

  const centre = target.left + target.width / 2;
  const maxLeft = viewport.width - viewport.margin - width;
  const left = Math.max(viewport.margin, Math.min(centre - width / 2, maxLeft));
  let top = side === 'up' ? target.bottom + gap : target.top - gap - total;
  // Keep the card itself inside the visible frame when neither side had full room.
  top = Math.max(frameTop, Math.min(top, frameBottom - total));
  const inset = tailInset(shape, height);
  const tx = Math.max(inset, Math.min(centre - left, width - inset));
  return { left, top, side, tx };
}
