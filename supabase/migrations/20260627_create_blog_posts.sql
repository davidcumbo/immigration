-- Blog feature table. NOTE: the original version of this file was never applied to
-- the database, so BlogPage/Feed queried a non-existent table (silently broken).
-- Re-applied 2026-07-24 with the columns the client actually uses (incl. urgency)
-- and SAFE RLS: public reads of published posts, admin-only writes.
CREATE TABLE IF NOT EXISTS public.blog_posts (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  title       TEXT NOT NULL,
  slug        TEXT NOT NULL UNIQUE,
  content     TEXT NOT NULL,
  summary     TEXT,
  cover_image TEXT,
  category    TEXT DEFAULT 'Geral',
  author_name TEXT DEFAULT 'Equipe Immigration',
  read_time   INTEGER DEFAULT 5,
  urgency     TEXT DEFAULT 'normal',
  is_published BOOLEAN DEFAULT true,
  created_at  TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.blog_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Anyone can view published blog posts" ON public.blog_posts;
DROP POLICY IF EXISTS "Admin can manage blog posts" ON public.blog_posts;
DROP POLICY IF EXISTS blog_posts_select ON public.blog_posts;
DROP POLICY IF EXISTS blog_posts_insert_admin ON public.blog_posts;
DROP POLICY IF EXISTS blog_posts_update_admin ON public.blog_posts;
DROP POLICY IF EXISTS blog_posts_delete_admin ON public.blog_posts;

CREATE POLICY blog_posts_select ON public.blog_posts
  FOR SELECT USING (is_published = true OR (select public.is_admin()));
CREATE POLICY blog_posts_insert_admin ON public.blog_posts
  FOR INSERT WITH CHECK ((select public.is_admin()));
CREATE POLICY blog_posts_update_admin ON public.blog_posts
  FOR UPDATE USING ((select public.is_admin())) WITH CHECK ((select public.is_admin()));
CREATE POLICY blog_posts_delete_admin ON public.blog_posts
  FOR DELETE USING ((select public.is_admin()));

CREATE INDEX IF NOT EXISTS idx_blog_posts_published_created
  ON public.blog_posts (is_published, created_at DESC);
