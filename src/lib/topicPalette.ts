/**
 * A topic's own colour, independent of the app's light, dark or pink mode.
 * Standard swatches are distinct hues. From any of them (or a colour the member
 * picks) the chat is painted in tones of that one family, and the words are the
 * ink that still reads on each tone.
 */

export interface TopicPalette {
  bg: string;
  bar: string;
  card: string;
  own: string;
  input: string;
  border: string;
  text: string;
  muted: string;
  cardText: string;
  ownText: string;
}

const INK = { r: 10, g: 10, b: 11 };
const PAPER = { r: 255, g: 255, b: 255 };

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function parseHex(input: string): { r: number; g: number; b: number } | null {
  const match = /^#([0-9a-fA-F]{6})$/.exec(input.trim());
  if (!match) return null;
  const n = parseInt(match[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

export function contrast(a: { r: number; g: number; b: number }, b: { r: number; g: number; b: number }): number {
  const L = (rgb: { r: number; g: number; b: number }) =>
    0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
  const hi = Math.max(L(a), L(b));
  const lo = Math.min(L(a), L(b));
  return (hi + 0.05) / (lo + 0.05);
}

function rgbToHsl(r: number, g: number, b: number): { h: number; s: number; l: number } {
  const R = r / 255;
  const G = g / 255;
  const B = b / 255;
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (max === R) h = ((G - B) / d) % 6;
  else if (max === G) h = (B - R) / d + 2;
  else h = (R - G) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l };
}

function hueToRgb(p: number, q: number, t: number): number {
  let x = t;
  if (x < 0) x += 1;
  if (x > 1) x -= 1;
  if (x < 1 / 6) return p + (q - p) * 6 * x;
  if (x < 1 / 2) return q;
  if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
  return p;
}

export function hslToHex(h: number, s: number, l: number): string {
  const S = clamp(s, 0, 1);
  const L = clamp(l, 0, 1);
  const H = ((h % 360) + 360) % 360;
  const q = L < 0.5 ? L * (1 + S) : L + S - L * S;
  const p = 2 * L - q;
  const hk = H / 360;
  const to = (t: number) => Math.round(hueToRgb(p, q, t) * 255);
  const hex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${hex(to(hk + 1 / 3))}${hex(to(hk))}${hex(to(hk - 1 / 3))}`;
}

function inkFor(bg: { r: number; g: number; b: number }): string {
  return contrast(bg, PAPER) >= contrast(bg, INK) ? '#ffffff' : '#0a0a0b';
}

function bestTone(h: number, s: number): { hex: string; text: string } {
  let chosen = { hex: hslToHex(h, s, 0.42), text: '#ffffff', score: 0 };
  for (let step = 0; step <= 20; step += 1) {
    const l = 0.16 + step * 0.035;
    const hex = hslToHex(h, s, l);
    const rgb = parseHex(hex);
    if (!rgb) continue;
    const onPaper = contrast(rgb, PAPER);
    const onInk = contrast(rgb, INK);
    const text = onPaper >= onInk ? '#ffffff' : '#0a0a0b';
    const score = Math.max(onPaper, onInk);
    if (score > chosen.score) chosen = { hex, text, score };
  }
  return chosen;
}

/** Sixty standard colours, one hue each, none repeated. */
export function standardTopicColors(): string[] {
  const seen = new Set<string>();
  const colors: string[] = [];
  for (let i = 0; i < 60; i += 1) {
    const hex = hslToHex(i * 6, 0.7, 0.48);
    if (seen.has(hex)) continue;
    seen.add(hex);
    colors.push(hex);
  }
  return colors;
}

/** Black, grey and white, then the sixty hues. None of these three is a hue. */
export const TOPIC_COLORS = ['#000000', '#808080', '#ffffff', ...standardTopicColors()];

const FALLBACK = '#1d9bf0';

/** The topic's own colour, filling a list card, and the ink that still reads on it. */
export function topicListFill(input: string): { background: string; color: string } {
  const parsed = parseHex(input);
  const rgb = parsed ?? parseHex(FALLBACK)!;
  return {
    background: parsed ? input : FALLBACK,
    color: contrast(rgb, PAPER) >= contrast(rgb, INK) ? '#ffffff' : '#0a0a0b',
  };
}

/** Tones of one family. The app theme is not consulted. */
export function topicPalette(input: string): TopicPalette {
  const parsed = parseHex(input) ?? parseHex(FALLBACK)!;
  const { h, s, l } = rgbToHsl(parsed.r, parsed.g, parsed.b);
  const family = s < 0.08 ? 0.04 : clamp(s, 0.35, 0.78);
  // A light colour (white, and a pale one a member picks) paints a light room.
  // Black and the hues keep a dark room of that family. The app theme is not read.
  const light = l >= 0.78;
  const bg = hslToHex(h, family * (light ? 0.15 : 0.72), light ? 0.96 : 0.1);
  const bar = hslToHex(h, family * (light ? 0.18 : 0.78), light ? 0.91 : 0.16);
  const card = hslToHex(h, family * (light ? 0.22 : 0.62), light ? 0.84 : 0.24);
  const inputBg = hslToHex(h, family * (light ? 0.1 : 0.55), light ? 0.98 : 0.08);
  const border = hslToHex(h, family * (light ? 0.12 : 0.4), light ? 0.72 : 0.36);
  const own = bestTone(h, family);
  const bgRgb = parseHex(bg)!;
  const cardRgb = parseHex(card)!;
  const text = inkFor(bgRgb);
  const cardText = inkFor(cardRgb);
  const mutedBase = text === '#ffffff'
    ? hslToHex(h, family * 0.22, 0.78)
    : hslToHex(h, family * 0.18, 0.32);
  const mutedRgb = parseHex(mutedBase)!;
  const muted = contrast(bgRgb, mutedRgb) >= 4.5 ? mutedBase : text;
  return {
    bg,
    bar,
    card,
    own: own.hex,
    input: inputBg,
    border,
    text,
    muted,
    cardText,
    ownText: own.text,
  };
}

export function topicSkinStyle(input: string): Record<string, string> {
  const skin = topicPalette(input);
  const fill = topicListFill(input);
  return {
    '--topic-bg': skin.bg,
    '--topic-bar': skin.bar,
    '--topic-card': skin.card,
    '--topic-own': skin.own,
    '--topic-input': skin.input,
    '--topic-border': skin.border,
    '--topic-text': skin.text,
    '--topic-muted': skin.muted,
    '--topic-card-text': skin.cardText,
    '--topic-own-text': skin.ownText,
    '--topic-fill': fill.background,
    '--topic-fill-ink': fill.color,
  };
}
