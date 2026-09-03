-- blog_posts — indexes matching how the Home sidebar actually reads.
--
-- The sidebar now runs two separate queries instead of one mixed list, because a single
-- "newest 8 posts" fetch let articles crowd news out entirely: the seeded SEO guides carry
-- future publication dates, so every slot was an article and a news item published today
-- never reached the payload.
--
-- The two queries are:
--
--   news      WHERE is_published AND is_news        ORDER BY created_at DESC LIMIT 4
--   articles  WHERE is_published AND NOT is_news    ORDER BY created_at DESC LIMIT 4
--
-- Neither existing index serves them well:
--
--   idx_blog_posts_published_created (is_published, created_at DESC)
--       Leading column is is_published, so the ordering is only usable after filtering to
--       one is_published value — which is fine — but is_news is not in the index, so every
--       candidate row still has to be fetched and filtered.
--
--   idx_blog_posts_news_created (is_news, created_at DESC) WHERE is_news = true
--       Missing is_published entirely, so unpublished drafts are scanned and discarded.
--
-- The two partial indexes below encode each query's predicate exactly, leaving created_at
-- as the only key column. That lets Postgres walk the index backwards and stop after four
-- rows: no filter step, no sort. On 57 rows this is not yet a performance problem — it is
-- inserted now because the cost of a missing index here is invisible until the table is
-- large enough that the Home page is already slow for everyone.
--
-- `is_news` is NOT NULL DEFAULT false, so `NOT is_news` is exact and total: every row falls
-- into precisely one of these two indexes, with no third state to leak through.
--
-- Plain CREATE INDEX rather than CONCURRENTLY: the table is tiny, and the brief lock is far
-- cheaper than the failure mode CONCURRENTLY carries (a leftover INVALID index if it is
-- interrupted).

CREATE INDEX IF NOT EXISTS idx_blog_posts_published_news_created
  ON public.blog_posts (created_at DESC)
  WHERE is_published AND is_news;

CREATE INDEX IF NOT EXISTS idx_blog_posts_published_articles_created
  ON public.blog_posts (created_at DESC)
  WHERE is_published AND NOT is_news;

COMMENT ON INDEX public.idx_blog_posts_published_news_created IS
  'Home sidebar news rail: published news, newest first. Predicate matches the query exactly so the LIMIT stops the index walk early.';

COMMENT ON INDEX public.idx_blog_posts_published_articles_created IS
  'Home sidebar articles rail: published non-news, newest first. Counterpart to idx_blog_posts_published_news_created.';

-- The older news index is now redundant: it lacks is_published, so the planner will prefer
-- the partial index above for every query that used it. Dropped rather than left to be
-- maintained on every write for no read benefit.
DROP INDEX IF EXISTS public.idx_blog_posts_news_created;

-- idx_blog_posts_published_created is deliberately KEPT: BlogPage still fetches the full
-- published list without splitting on is_news, and that query has no better index.
