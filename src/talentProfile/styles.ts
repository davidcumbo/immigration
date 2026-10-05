/**
 * The CV styles a member can choose. A style is a LAYOUT (one of four page structures, see
 * CvDocument.tsx) dressed by plain CSS (cv.css, `.tp-style--<id>`): type, rules, frames and — for
 * the African styles — small monochrome SVG patterns used as masks, so they take the chosen colour
 * and cost a few hundred bytes each. No web fonts and no images are downloaded for any style.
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
  /** A patterned frame around the page (cv.css `.tp-framed`). */
  framed?: boolean;
  /** A pale sidebar with dark text instead of the dark one (cv-styles.css `.tp-side-light`). */
  sideLight?: boolean;
}

export const CV_STYLES = [
  // ── Africa ───────────────────────────────────────────────────────────────────────────
  { id: 'af_heritage', region: 'africa', layout: 'classic_sidebar', accent: 'indigo', framed: true },
  { id: 'af_kente', region: 'africa', layout: 'classic_sidebar', accent: 'forest', framed: true },
  { id: 'af_adinkra', region: 'africa', layout: 'modern', accent: 'indigo' },
  { id: 'af_adire', region: 'africa', layout: 'executive', accent: 'indigo' },
  { id: 'af_bogolan', region: 'africa', layout: 'modern', accent: 'earth' },
  { id: 'af_ndebele', region: 'africa', layout: 'executive', accent: 'teal' },
  { id: 'af_sahel', region: 'africa', layout: 'classic_sidebar', accent: 'earth' },
  { id: 'af_ubuntu', region: 'africa', layout: 'minimal', accent: 'forest' },
  // ── Europe ───────────────────────────────────────────────────────────────────────────
  { id: 'eu_classic', region: 'europe', layout: 'minimal', accent: 'blue' },
  { id: 'eu_swiss', region: 'europe', layout: 'executive', accent: 'graphite' },
  { id: 'eu_french', region: 'europe', layout: 'executive', accent: 'navy' },
  { id: 'eu_nordic', region: 'europe', layout: 'modern', accent: 'teal' },
  { id: 'eu_iberian', region: 'europe', layout: 'classic_sidebar', accent: 'blue', sideLight: true },
  { id: 'eu_british', region: 'europe', layout: 'minimal', accent: 'navy' },
  // ── Canada ───────────────────────────────────────────────────────────────────────────
  { id: 'ca_classic', region: 'canada', layout: 'minimal', accent: 'navy' },
  { id: 'ca_modern', region: 'canada', layout: 'modern', accent: 'teal' },
  { id: 'ca_compact', region: 'canada', layout: 'minimal', accent: 'graphite' },
  { id: 'ca_professional', region: 'canada', layout: 'executive', accent: 'blue' },
  // ── The Americas ─────────────────────────────────────────────────────────────────────
  { id: 'us_academic', region: 'america', layout: 'executive', accent: 'graphite' },
  { id: 'us_modern', region: 'america', layout: 'modern', accent: 'blue' },
  { id: 'us_tech', region: 'america', layout: 'minimal', accent: 'teal' },
  { id: 'us_creative', region: 'america', layout: 'classic_sidebar', accent: 'navy', sideLight: true },
  { id: 'latam_classic', region: 'america', layout: 'classic_sidebar', accent: 'blue' },
  // ── HIMMIH originals ─────────────────────────────────────────────────────────────────
  { id: 'classic_sidebar', region: 'himmih', layout: 'classic_sidebar', accent: 'blue' },
  { id: 'modern', region: 'himmih', layout: 'modern', accent: 'blue' },
  { id: 'minimal', region: 'himmih', layout: 'minimal', accent: 'graphite' },
  { id: 'executive', region: 'himmih', layout: 'executive', accent: 'navy' },
] as const satisfies readonly CvStyle[];

export type StyleId = typeof CV_STYLES[number]['id'];

const BY_ID = new Map<string, CvStyle>(CV_STYLES.map((style) => [style.id, style]));

/** A saved id from a newer or older editor falls back to the default style, never to nothing. */
export function styleById(id: string | null | undefined): CvStyle {
  return BY_ID.get(id ?? '') ?? BY_ID.get('classic_sidebar')!;
}
