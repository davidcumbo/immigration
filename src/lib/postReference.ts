/**
 * A post can reference one published blog ARTICLE as a "read more" link — shown in the
 * feed as a small button beside the slide-carousel dots. See
 * 20260926150000_post_article_reference.sql: one nullable FK column on `posts`
 * (referenced_article_id), validated at write time by a trigger so a post can only ever
 * point at a published, non-news blog_posts row — RLS on `blog_posts` is still what
 * actually gates whether the embed below resolves to anything.
 */

import { useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';

/** The columns any query must select for a post to resolve its referenced article. */
export const POST_REFERENCE_SELECT =
  'referenced_article:blog_posts!posts_referenced_article_id_fkey(id, title, slug, summary, cover_image, category)';

export interface ReferencedArticle {
  id: string;
  title: string;
  slug: string;
  summary: string | null;
  coverImage: string | null;
  category: string | null;
}

interface ReferencedArticleRow {
  id: string;
  title: string;
  slug: string;
  summary: string | null;
  cover_image: string | null;
  category: string | null;
}

/**
 * Normalizes the `referenced_article` embed. Mirrors mapPollRow's own normalization
 * (pollDraft.ts): PostgREST does not reliably infer a to-one embed's cardinality from a
 * plain FK column, so a caller may get back a bare object or a one-element array
 * depending on the query shape.
 */
export function mapReferencedArticle(
  row: ReferencedArticleRow | ReferencedArticleRow[] | null | undefined
): ReferencedArticle | null {
  const r = Array.isArray(row) ? row[0] : row;
  if (!r) return null;
  return {
    id: r.id,
    title: r.title,
    slug: r.slug,
    summary: r.summary,
    coverImage: r.cover_image,
    category: r.category,
  };
}

const SEARCH_DEBOUNCE_MS = 250;
const SEARCH_MIN_LENGTH = 2;
const SEARCH_LIMIT = 8;

/**
 * Debounced article search for the post composer's reference picker.
 *
 * Reads `blog_posts` directly from the browser rather than through a Worker route —
 * every row this can possibly return (is_published = true) is already public, readable
 * by anon, and BlogPage's own list already queries this same table the same way; adding
 * a server hop here would protect nothing.
 */
export function useArticleReferenceSearch(query: string, enabled = true) {
  const [results, setResults] = useState<ReferencedArticle[]>([]);
  const [loading, setLoading] = useState(false);
  const trimmed = useMemo(() => query.trim(), [query]);

  useEffect(() => {
    if (!enabled || trimmed.length < SEARCH_MIN_LENGTH) {
      setResults([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const { data, error } = await supabase
          .from('blog_posts')
          .select('id, title, slug, summary, cover_image, category')
          .eq('is_published', true)
          .eq('is_news', false)
          .ilike('title', `%${trimmed}%`)
          .order('created_at', { ascending: false })
          .limit(SEARCH_LIMIT);
        if (cancelled) return;
        if (error) {
          console.error('Article reference search failed:', error);
          setResults([]);
          return;
        }
        setResults((data || []).map((row: ReferencedArticleRow) => ({
          id: row.id,
          title: row.title,
          slug: row.slug,
          summary: row.summary,
          coverImage: row.cover_image,
          category: row.category,
        })));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, SEARCH_DEBOUNCE_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed, enabled]);

  return { results, loading };
}
