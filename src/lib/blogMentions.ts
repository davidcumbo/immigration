/**
 * Blog-article mentions in comments and group chat.
 *
 * People stay on `@username` (blue). Articles use `&slug` in the text (green),
 * so hyphens in real blog slugs work and never collide with people handles.
 * Persistence is by article id via register_*_blog_mentions.
 */

import { supabase } from './supabase';
import type { ReferencedArticle } from './postReference';

export const BLOG_MENTION_MAX = 5;
export const BLOG_MENTION_SUGGEST_LIMIT = 8;
export const BLOG_MENTION_SEARCH_MIN = 2;

/** `&slug` — letters/digits/_/- , 2–80 (matches real blog_posts.slug). */
const AMP_TOKEN_RE = /(^|[^A-Za-z0-9_&])&([A-Za-z0-9_][A-Za-z0-9_-]{0,79})\b/g;

export type BlogMentionRef = {
  articleId: string;
  slug: string;
  title: string;
};

export type BlogMentionCandidate = ReferencedArticle & {
  /** Token inserted after `&` (the published slug). */
  token: string;
};

export type BlogMentionSegment =
  | { kind: 'text'; value: string }
  | { kind: 'blog'; value: string; articleId: string; slug: string; title: string };

export function isBlogMentionSlug(value: string): boolean {
  return /^[A-Za-z0-9_][A-Za-z0-9_-]{1,79}$/.test(value);
}

/** Active `&query` at the caret (same shape as @ mentionQueryAtCaret). */
export function blogMentionQueryAtCaret(
  text: string,
  caret: number,
): { query: string; start: number; end: number } | null {
  if (caret < 0 || caret > text.length) return null;
  const before = text.slice(0, caret);
  const m = before.match(/(^|[^A-Za-z0-9_&])&([A-Za-z0-9_-]*)$/);
  if (!m) return null;
  const query = m[2] || '';
  const start = before.length - query.length - 1;
  return { query, start, end: caret };
}

export function applyBlogMentionAtCaret(
  text: string,
  caret: number,
  slug: string,
): { text: string; caret: number } {
  const active = blogMentionQueryAtCaret(text, caret);
  // Also allow replacing an open `@` query when the picker inserted an article.
  if (!active) {
    const at = text.slice(0, caret).match(/(^|[^A-Za-z0-9_])@([A-Za-z0-9_]*)$/);
    if (!at) return { text, caret };
    const query = at[2] || '';
    const start = caret - query.length - 1;
    const insertion = `&${slug} `;
    const next = text.slice(0, start) + insertion + text.slice(caret);
    return { text: next, caret: start + insertion.length };
  }
  const insertion = `&${slug} `;
  const next = text.slice(0, active.start) + insertion + text.slice(active.end);
  return { text: next, caret: active.start + insertion.length };
}

export function blogMentionCandidateFromArticle(row: ReferencedArticle): BlogMentionCandidate | null {
  const slug = (row.slug || '').trim();
  if (!isBlogMentionSlug(slug)) return null;
  return { ...row, token: slug };
}

/**
 * Debounced-friendly search of published platform articles (and news).
 * Same public table BlogPage / post reference already read from the browser.
 */
export async function searchBlogMentionCandidates(
  query: string,
  limit = BLOG_MENTION_SUGGEST_LIMIT,
): Promise<BlogMentionCandidate[]> {
  const trimmed = query.trim().replace(/[%_,.()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (trimmed.length < BLOG_MENTION_SEARCH_MIN) return [];

  const { data, error } = await supabase
    .from('blog_posts')
    .select('id, title, slug, summary, cover_image, category')
    .eq('is_published', true)
    .or(`title.ilike.%${trimmed}%,slug.ilike.%${trimmed}%`)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) {
    console.error('Blog mention search failed:', error);
    return [];
  }

  const out: BlogMentionCandidate[] = [];
  for (const row of data || []) {
    const mapped = blogMentionCandidateFromArticle({
      id: row.id,
      title: row.title,
      slug: row.slug,
      summary: row.summary,
      coverImage: row.cover_image,
      category: row.category,
    });
    if (mapped) out.push(mapped);
  }
  return out;
}

/** Resolve `&slug` tokens to article ids using a slug → candidate map. */
export function resolveBlogMentionIds(
  text: string,
  bySlug: Map<string, BlogMentionCandidate>,
): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  AMP_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = AMP_TOKEN_RE.exec(text)) !== null) {
    const slug = m[2];
    const hit = bySlug.get(slug.toLowerCase());
    if (!hit || seen.has(hit.id)) continue;
    seen.add(hit.id);
    found.push(hit.id);
    if (found.length >= BLOG_MENTION_MAX) break;
  }
  return found;
}

export function resolveBlogMentionRefs(
  text: string,
  bySlug: Map<string, BlogMentionCandidate>,
): BlogMentionRef[] {
  const ids = resolveBlogMentionIds(text, bySlug);
  if (ids.length === 0) return [];
  const byId = new Map(Array.from(bySlug.values()).map((c) => [c.id, c]));
  const refs: BlogMentionRef[] = [];
  for (const id of ids) {
    const hit = byId.get(id);
    if (hit) refs.push({ articleId: hit.id, slug: hit.slug, title: hit.title });
  }
  return refs;
}

export function blogMentionsForDisplay(
  text: string,
  registered: BlogMentionRef[] | undefined,
  bySlug: Map<string, BlogMentionCandidate>,
): BlogMentionRef[] {
  if (registered && registered.length > 0) return registered;
  return resolveBlogMentionRefs(text, bySlug);
}

export function blogMentionCandidateMap(
  rows: BlogMentionCandidate[],
): Map<string, BlogMentionCandidate> {
  const map = new Map<string, BlogMentionCandidate>();
  for (const c of rows) map.set(c.token.toLowerCase(), c);
  return map;
}

/** Split plain text into text + green blog mentions (by registered slug). */
export function blogMentionSegments(
  text: string,
  mentions: BlogMentionRef[],
): BlogMentionSegment[] {
  if (!text) return [];
  const bySlug = new Map(
    mentions.filter((m) => m.slug).map((m) => [m.slug.toLowerCase(), m] as const),
  );
  if (bySlug.size === 0) return [{ kind: 'text', value: text }];

  const segments: BlogMentionSegment[] = [];
  let last = 0;
  AMP_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = AMP_TOKEN_RE.exec(text)) !== null) {
    const slug = m[2];
    const hit = bySlug.get(slug.toLowerCase());
    const tokenStart = m.index + m[1].length;
    if (tokenStart > last) {
      segments.push({ kind: 'text', value: text.slice(last, tokenStart) });
    }
    if (hit) {
      segments.push({
        kind: 'blog',
        value: hit.title || `&${slug}`,
        articleId: hit.articleId,
        slug: hit.slug,
        title: hit.title,
      });
    } else {
      segments.push({ kind: 'text', value: `&${slug}` });
    }
    last = tokenStart + slug.length + 1;
  }
  if (last < text.length) segments.push({ kind: 'text', value: text.slice(last) });
  return segments;
}

export function blogArticlePath(slug: string): string {
  return `/blog/${encodeURIComponent(slug)}`;
}

/** Slugs present as `&token` in plain text (deduped, capped). */
export function blogMentionSlugsInText(text: string): string[] {
  if (!text || !text.includes('&')) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  AMP_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = AMP_TOKEN_RE.exec(text)) !== null) {
    const slug = m[2];
    if (!isBlogMentionSlug(slug)) continue;
    const key = slug.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(slug);
    if (out.length >= BLOG_MENTION_MAX) break;
  }
  return out;
}

/**
 * Load published article titles for known slugs (DM/story/short paint without a join table).
 * Returns slug(lower) → exact blog_posts.title.
 */
export async function fetchBlogMentionTitlesBySlug(
  slugs: string[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const unique = [...new Set(slugs.map((s) => s.trim()).filter(isBlogMentionSlug))];
  if (unique.length === 0) return map;
  const { data, error } = await supabase
    .from('blog_posts')
    .select('slug, title')
    .eq('is_published', true)
    .in('slug', unique);
  if (error) {
    console.error('Blog mention title hydrate failed:', error);
    return map;
  }
  for (const row of data || []) {
    if (row.slug && row.title) map.set(String(row.slug).toLowerCase(), String(row.title));
  }
  return map;
}

/**
 * Paint-only refs from plain text (posts/stories/shorts/DMs without a join table).
 * Title falls back to a readable slug until a composer cache supplies a real title.
 */
export function blogMentionsFromPlainText(
  text: string,
  titleBySlug?: Map<string, string>,
): BlogMentionRef[] {
  if (!text || !text.includes('&')) return [];
  const refs: BlogMentionRef[] = [];
  const seen = new Set<string>();
  AMP_TOKEN_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = AMP_TOKEN_RE.exec(text)) !== null) {
    const slug = m[2];
    if (!isBlogMentionSlug(slug)) continue;
    const key = slug.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const titled = titleBySlug?.get(key);
    refs.push({
      articleId: key,
      slug,
      title: titled || slug.replace(/-/g, ' '),
    });
    if (refs.length >= BLOG_MENTION_MAX) break;
  }
  return refs;
}
