/**
 * The CV styles a member can choose. A style is a LAYOUT (one of four page structures, see
 * CvDocument.tsx) dressed by plain CSS (cv-styles.css, `.tp-style--<id>`): type, rules, frames and — for
 * the African styles — small monochrome SVG drawings used as masks, so they take the chosen colour
 * in up to three tones (deep, accent, pale) and cost about a kilobyte each. No web fonts and no images are downloaded for any style.
 *
 * Text is never drawn over a busy pattern: patterns live in frames, bands and margins; inside the
 * text area a pattern is at most a faint watermark. Colours stay within the CV accents (no yellow,
 * no red, no gradients — AGENTS.md).
 */

export const LAYOUTS = ['classic_sidebar', 'modern', 'minimal', 'executive'] as const;
export type Layout = typeof LAYOUTS[number];

export const REGIONS = ['africa', 'europe', 'canada', 'america', 'himmih'] as const;
export type Region = typeof REGIONS[number];

export interface CvStyle {
  id: string;
  region: Region;
  layout: Layout;
  /** The colour the style is designed around; the member may still choose another. */
  accent: 'blue' | 'graphite' | 'navy' | 'teal' | 'indigo' | 'forest' | 'earth';
  /** A patterned frame around the page (cv-styles.css `.tp-framed`). */
  framed?: boolean;
  /**
   * No longer offered in the editor; kept so a profile saved with it (or by an editor still open
   * in an older tab) keeps rendering exactly as before.
   */
  legacy?: boolean;
}

/**
 * The 15 styles offered: 10 African first, then Europe, Canada, the Americas and the HIMMIH
 * default. The African styles are original drawings after African craft (cv-styles.css): Panfilo —
 * kente weave and tribal triangles; Bekombe — tribal bands in the margins; Cumbo — mud cloth;
 * Lenvo — sona (lusona) sand drawings of Angola; Dambo — spirals and rings; Empunú — a sun
 * mandala and fish scales; Baoba — imbondeiros (baobabs); Kitoko — patchwork border; Nzau —
 * elephants on a savanna wave; Bakama — carved masks, eyes and suns.
 */
export const CV_STYLES = [
  // ── Africa (in the order the product chose) ──────────────────────────────────────────
  { id: 'af_panfilo', region: 'africa', layout: 'classic_sidebar', accent: 'forest', framed: true },
  { id: 'af_bekombe', region: 'africa', layout: 'executive', accent: 'indigo' },
  { id: 'af_cumbo', region: 'africa', layout: 'modern', accent: 'graphite' },
  { id: 'af_lenvo', region: 'africa', layout: 'minimal', accent: 'navy' },
  { id: 'af_dambo', region: 'africa', layout: 'minimal', accent: 'forest' },
  { id: 'af_empunu', region: 'africa', layout: 'executive', accent: 'blue' },
  { id: 'af_baoba', region: 'africa', layout: 'classic_sidebar', accent: 'earth' },
  { id: 'af_kitoko', region: 'africa', layout: 'classic_sidebar', accent: 'indigo', framed: true },
  { id: 'af_nzau', region: 'africa', layout: 'executive', accent: 'teal' },
  { id: 'af_bakama', region: 'africa', layout: 'modern', accent: 'earth' },
  // ── Europe ───────────────────────────────────────────────────────────────────────────
  { id: 'eu_classic', region: 'europe', layout: 'minimal', accent: 'blue' },
  { id: 'eu_swiss', region: 'europe', layout: 'executive', accent: 'graphite' },
  // ── Canada ───────────────────────────────────────────────────────────────────────────
  { id: 'ca_classic', region: 'canada', layout: 'minimal', accent: 'navy' },
  // ── The Americas ─────────────────────────────────────────────────────────────────────
  { id: 'us_modern', region: 'america', layout: 'modern', accent: 'blue' },
  // ── HIMMIH — the default, and the style of every profile created before these ─────────
  { id: 'classic_sidebar', region: 'himmih', layout: 'classic_sidebar', accent: 'blue' },
  // ── Earlier HIMMIH layouts, still rendered, no longer offered ──────────────────────────
  { id: 'modern', region: 'himmih', layout: 'modern', accent: 'blue', legacy: true },
  { id: 'minimal', region: 'himmih', layout: 'minimal', accent: 'graphite', legacy: true },
  { id: 'executive', region: 'himmih', layout: 'executive', accent: 'navy', legacy: true },
] as const satisfies readonly CvStyle[];

/** What the editor offers. */
export const OFFERED_STYLES: ReadonlyArray<typeof CV_STYLES[number]> = CV_STYLES.filter((style) => !('legacy' in style && style.legacy));

export type StyleId = typeof CV_STYLES[number]['id'];

const BY_ID = new Map<string, CvStyle>(CV_STYLES.map((style) => [style.id, style]));

/** A saved id from a newer or older editor falls back to the default style, never to nothing. */
export function styleById(id: string | null | undefined): CvStyle {
  return BY_ID.get(id ?? '') ?? BY_ID.get('classic_sidebar')!;
}
