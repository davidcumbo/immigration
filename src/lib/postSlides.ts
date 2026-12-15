/**
 * Slide model for content posts.
 *
 * A post is a COVER (image_url / title / content — unchanged columns) followed by
 * an ordered list of slides stored in `post_slides`. Posts created before slides
 * existed have zero rows there; `resolvePostSlides` derives a single slide from
 * their content at read time, so old posts render in the new format without any
 * data migration and without losing a character.
 */

import { extractExternalVideoUrl } from './utils';
import { DEFAULT_SLIDE_COLOR, normalizeHex } from './slideThemes';
import { isPickedCover } from './postCovers';

export const MAX_SLIDES_PER_POST = 20;

/** Horizontal alignment of the title/content block. Default is always 'center'. */
export type TextAlign = 'left' | 'center' | 'right';
/** Where the title/content block sits vertically in its fixed-size box. */
export type VerticalAlign = 'top' | 'center' | 'bottom';

export const DEFAULT_TEXT_ALIGN: TextAlign = 'center';
export const DEFAULT_VERTICAL_ALIGN: VerticalAlign = 'center';

function normalizeTextAlign(value: string | null | undefined): TextAlign {
  return value === 'left' || value === 'right' ? value : DEFAULT_TEXT_ALIGN;
}

function normalizeVerticalAlign(value: string | null | undefined): VerticalAlign {
  return value === 'top' || value === 'bottom' ? value : DEFAULT_VERTICAL_ALIGN;
}

/** `text-align` for the title/content block. */
export function textAlignClass(align: TextAlign): string {
  return align === 'left' ? 'text-left' : align === 'right' ? 'text-right' : 'text-center';
}

/** Where the title/content block sits in its flex-col box — applies to the
 *  container the block is packed into, not the block itself. */
export function verticalAlignClass(align: VerticalAlign): string {
  return align === 'top' ? 'justify-start' : align === 'bottom' ? 'justify-end' : 'justify-center';
}

export interface PostSlide {
  id: string;
  position: number;
  backgroundColor: string;
  title: string | null;
  content: string | null;
  textAlign: TextAlign;
  verticalAlign: VerticalAlign;
  createdAt?: string | null;
}

/** Row shape as selected from `post_slides`. */
export interface PostSlideRow {
  id: string;
  position: number;
  background_color: string | null;
  title: string | null;
  content: string | null;
  text_align?: string | null;
  vertical_align?: string | null;
  created_at?: string | null;
}

/** The columns any query must select for a post to render its slides. */
export const POST_SLIDES_SELECT = 'slides:post_slides(id, position, background_color, title, content, text_align, vertical_align, created_at)';

export function mapSlideRows(rows: PostSlideRow[] | null | undefined): PostSlide[] {
  if (!rows || rows.length === 0) return [];
  return [...rows]
    .sort((a, b) => a.position - b.position)
    .map((row, index) => ({
      id: row.id,
      position: index,
      backgroundColor: normalizeHex(row.background_color),
      title: row.title,
      content: row.content,
      textAlign: normalizeTextAlign(row.text_align),
      verticalAlign: normalizeVerticalAlign(row.vertical_align),
      createdAt: row.created_at ?? null,
    }));
}

/** True when the HTML string carries no visible text. */
export function isBlankHtml(html: string | null | undefined): boolean {
  if (!html) return true;
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim().length === 0;
}

/** Plain-text length of rich content — used for the "this slide is too long" hint. */
export function slideTextLength(html: string | null | undefined): number {
  if (!html) return 0;
  return html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().length;
}

/** Starting size for a slide; the feed renderer measures and reduces further. */
export function getAdaptiveSlideFontSize(
  title: string | null | undefined,
  html: string | null | undefined,
): number {
  const length = slideTextLength(html) + (title?.trim().length || 0) * 1.5;
  if (length <= 120) return 25;
  if (length <= 240) return 22;
  if (length <= 400) return 18;
  if (length <= 600) return 14;
  if (length <= 850) return 10;
  if (length <= 1100) return 8;
  if (length <= 1500) return 7;
  return 6;
}

/**
 * Notes `/compose` body size: Aa S/M/L/XL (`--notes-font-size`) as the preferred
 * size, clamped down to the adaptive px when the slide text is long — same small
 * sizes the canvas used before Aa wiring.
 */
export function notesSlideFontSizeCss(adaptivePx: number): string {
  const px = Number.isFinite(adaptivePx) ? Math.max(6, Math.round(adaptivePx)) : 16;
  return `min(var(--notes-font-size, 1.1875rem), ${px}px)`;
}

/** Above this many characters a single slide stops being comfortable to read. */
export const SLIDE_LENGTH_HINT = 850;

/**
 * Target plain-text budget when auto-splitting a long slide.
 * Lands in the ~18px band of `getAdaptiveSlideFontSize` so each piece stays readable.
 */
export const SLIDE_VISIBLE_CHARS = 400;

/** Soft cap on list items / paragraphs / wrapped lines packed into one slide. */
export const SLIDE_VISIBLE_LINES = 10;

type SlideBlock = {
  /** Markup for this unit (a `<li>`, `<p>`, …). */
  html: string;
  plain: string;
  kind: 'li' | 'p' | 'other';
};

function plainFromHtml(html: string): string {
  return html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Break a single oversized plain string into word-aware `<p>` chunks. */
function chunkPlainText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const parts: string[] = [];
  let buf: string[] = [];
  let len = 0;
  for (const word of words) {
    const next = len === 0 ? word.length : len + 1 + word.length;
    if (buf.length > 0 && next > maxChars) {
      parts.push(`<p>${buf.join(' ')}</p>`);
      buf = [word];
      len = word.length;
    } else {
      buf.push(word);
      len = next;
    }
  }
  if (buf.length > 0) parts.push(`<p>${buf.join(' ')}</p>`);
  return parts;
}

/**
 * Turn rich HTML into ordered block units so auto-split can keep list items
 * and paragraphs intact instead of cutting mid-sentence when possible.
 */
export function extractSlideBlocks(html: string): SlideBlock[] {
  const source = (html || '').trim();
  if (!source || isBlankHtml(source)) return [];

  const liMatches = [...source.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)];
  if (liMatches.length >= 2 || (liMatches.length === 1 && /<ul\b|<ol\b/i.test(source))) {
    return liMatches.map((match) => {
      const inner = match[1] ?? '';
      return { html: `<li>${inner}</li>`, plain: plainFromHtml(inner), kind: 'li' as const };
    }).filter((block) => block.plain.length > 0);
  }

  const paraMatches = [...source.matchAll(/<(p|h[1-6]|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)];
  if (paraMatches.length > 0) {
    return paraMatches.map((match) => {
      const tag = (match[1] || 'p').toLowerCase();
      const inner = match[2] ?? '';
      const kind = tag === 'p' ? 'p' as const : 'other' as const;
      return {
        html: `<${tag}>${inner}</${tag}>`,
        plain: plainFromHtml(inner),
        kind,
      };
    }).filter((block) => block.plain.length > 0);
  }

  // TipTap sometimes stores soft breaks as <br> inside one paragraph wrapper we already missed.
  const withBreaks = source
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  const lines = withBreaks.split(/\n+/).map((line) => plainFromHtml(line)).filter(Boolean);
  if (lines.length > 1) {
    return lines.map((line) => ({ html: `<p>${line}</p>`, plain: line, kind: 'p' as const }));
  }

  const plain = plainFromHtml(source);
  if (!plain) return [];
  return [{ html: `<p>${plain}</p>`, plain, kind: 'p' }];
}

function wrapSlideBlocks(blocks: SlideBlock[]): string {
  if (blocks.length === 0) return '';
  if (blocks.every((block) => block.kind === 'li')) {
    return `<ul>${blocks.map((block) => block.html).join('')}</ul>`;
  }
  return blocks.map((block) => (
    block.kind === 'li' ? `<ul>${block.html}</ul>` : block.html
  )).join('');
}

/**
 * Split oversized slide HTML into several readable pieces.
 * Packs whole blocks (list items / paragraphs) until `SLIDE_VISIBLE_LINES` or
 * `SLIDE_VISIBLE_CHARS` would be exceeded — so each resulting slide stays visible
 * at a comfortable size. Oversized single blocks are word-wrapped.
 */
export function splitSlideHtml(
  html: string,
  options: { maxLines?: number; maxChars?: number } = {},
): string[] {
  const maxLines = options.maxLines ?? SLIDE_VISIBLE_LINES;
  const maxChars = options.maxChars ?? SLIDE_VISIBLE_CHARS;
  const blocks = extractSlideBlocks(html);
  if (blocks.length === 0) return isBlankHtml(html) ? [] : [html];

  const expanded: SlideBlock[] = [];
  for (const block of blocks) {
    if (block.plain.length <= maxChars) {
      expanded.push(block);
      continue;
    }
    for (const piece of chunkPlainText(block.plain, maxChars)) {
      expanded.push({ html: piece, plain: plainFromHtml(piece), kind: 'p' });
    }
  }

  const chunks: string[] = [];
  let bucket: SlideBlock[] = [];
  let bucketChars = 0;

  const flush = () => {
    if (bucket.length === 0) return;
    chunks.push(wrapSlideBlocks(bucket));
    bucket = [];
    bucketChars = 0;
  };

  for (const block of expanded) {
    const nextChars = bucketChars === 0 ? block.plain.length : bucketChars + 1 + block.plain.length;
    const wouldOverflow =
      bucket.length > 0
      && (bucket.length >= maxLines || nextChars > maxChars);
    if (wouldOverflow) flush();
    bucket.push(block);
    bucketChars = bucketChars === 0 ? block.plain.length : bucketChars + 1 + block.plain.length;
  }
  flush();

  return chunks.length > 0 ? chunks : [html];
}

interface SlideSourcePost {
  id: string;
  content?: string | null;
  slides?: PostSlide[] | null;
  youtube_url?: string | null;
  /** A picked cover (Canvas or the legacy /covers/... picker) already burns
   *  `content` onto the image itself — see PostCoverView. Needed here so the
   *  legacy-slide fallback below doesn't duplicate that same text as a second,
   *  redundant swipeable panel. */
  image?: string | null;
  backgroundId?: string | null;
}

/**
 * The slides to display for a post.
 *
 * - Post saved with slides → those slides.
 * - A picked cover (Canvas or legacy) → none: its content is already shown as
 *   text overlaid on the cover photo itself (PostCoverView), so there is
 *   nothing left for a slide to add.
 * - Legacy post with a plain/uploaded image (or none) → one derived slide
 *   holding the full original content, since that is otherwise the only
 *   place its caption is shown in the feed card.
 * - Video post without slides → none, so the video player is left untouched.
 */
export function resolvePostSlides(post: SlideSourcePost): PostSlide[] {
  if (post.slides && post.slides.length > 0) return post.slides;

  const isVideoPost = !!(post.youtube_url || extractExternalVideoUrl(post.content || ''));
  const hasPickedCover = !!post.backgroundId || isPickedCover(post.image);
  if (isVideoPost || isBlankHtml(post.content) || hasPickedCover) return [];

  return [
    {
      id: `${post.id}-legacy-slide`,
      position: 0,
      backgroundColor: DEFAULT_SLIDE_COLOR,
      title: null,
      content: post.content ?? null,
      textAlign: DEFAULT_TEXT_ALIGN,
      verticalAlign: DEFAULT_VERTICAL_ALIGN,
    },
  ];
}

/**
 * Remembered slide per post while the tab is alive.
 *
 * Scrolling away from a post and back keeps it on the slide the reader left it
 * on, and opening the post opens on that same slide. Module state, so a page
 * reload starts everyone back at the cover.
 */
const slidePositions = new Map<string, number>();

export function getSlidePosition(postId: string): number {
  return slidePositions.get(postId) ?? 0;
}

export function setSlidePosition(postId: string, index: number): void {
  if (index <= 0) slidePositions.delete(postId);
  else slidePositions.set(postId, index);
}

export function clearSlidePositions(): void {
  slidePositions.clear();
}

/** Payload accepted by the `save_post_slides` RPC. */
export interface SlideDraft {
  /** Client-side id only — the DB assigns real ids. */
  key: string;
  title: string;
  content: string;
  backgroundColor: string;
  textAlign: TextAlign;
  verticalAlign: VerticalAlign;
}

export function createSlideDraft(backgroundColor = DEFAULT_SLIDE_COLOR): SlideDraft {
  return {
    key: `slide-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title: '',
    content: '',
    backgroundColor,
    textAlign: DEFAULT_TEXT_ALIGN,
    verticalAlign: DEFAULT_VERTICAL_ALIGN,
  };
}

/**
 * Replace one oversized draft with several readable pieces (title stays on the first).
 * Returns null when there is nothing to split or the index is out of range.
 */
export function applySlideSplit(
  slides: SlideDraft[],
  activeIndex: number,
): { slides: SlideDraft[]; activeKey: string } | null {
  const active = slides[activeIndex];
  if (!active) return null;
  const chunks = splitSlideHtml(active.content);
  if (chunks.length <= 1) return null;
  const room = Math.max(1, MAX_SLIDES_PER_POST - slides.length + 1);
  const used = chunks.slice(0, room);
  if (used.length < chunks.length) {
    used[used.length - 1] = `${used[used.length - 1]}${chunks.slice(used.length).join('')}`;
  }
  const replacements: SlideDraft[] = used.map((content, index) => {
    if (index === 0) return { ...active, content };
    return {
      ...createSlideDraft(active.backgroundColor),
      title: '',
      content,
      textAlign: active.textAlign,
      verticalAlign: active.verticalAlign,
    };
  });
  const next = [...slides];
  next.splice(activeIndex, 1, ...replacements);
  return { slides: next, activeKey: replacements[0].key };
}

/** Loads a saved post's slides back into the composer — the DB id becomes the
 *  draft's client-side key, which is safe: it's never sent back, only used for
 *  React's list identity and to route edits to the right slide. */
export function slidesToDrafts(slides: PostSlide[]): SlideDraft[] {
  return slides.map((s) => ({
    key: s.id,
    title: s.title || '',
    content: s.content || '',
    backgroundColor: s.backgroundColor,
    textAlign: s.textAlign,
    verticalAlign: s.verticalAlign,
  }));
}

/** Drops empty slides and shapes the rest for the RPC. */
export function toSlidePayload(drafts: SlideDraft[]) {
  return drafts
    .filter((draft) => draft.title.trim().length > 0 || !isBlankHtml(draft.content))
    .slice(0, MAX_SLIDES_PER_POST)
    .map((draft) => ({
      background_color: normalizeHex(draft.backgroundColor),
      title: draft.title.trim() || null,
      content: isBlankHtml(draft.content) ? null : draft.content,
      text_align: draft.textAlign,
      vertical_align: draft.verticalAlign,
    }));
}
