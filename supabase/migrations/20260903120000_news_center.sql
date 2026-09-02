-- News Centre: lets admins, national leaders (platform_role = 'leader') and city leaders
-- (platform_role = 'coordinator') publish news that every authenticated user can read,
-- reusing the existing `blog_posts` table rather than forking a parallel one.
--
-- Deliberately simple, per the product ask: no draft/approval workflow — a news item is
-- published the moment its author (who already holds one of these three roles) creates it,
-- exactly like the admin-authored blog articles already are. `is_published` stays available
-- for an admin to unpublish something after the fact, but authors do not choose it.
--
-- `is_news` distinguishes a news item from an evergreen SEO article. It is additive to the
-- existing (slightly informal) client-side heuristic — id prefix `news-` or category
-- 'Notícias' — so old hardcoded/demo rows keep classifying the same way; this column is only
-- consulted going forward for real, database-backed news.
--
-- Because news rows are still ordinary `blog_posts` rows with `is_published = true`, they
-- automatically inherit everything already built for the public SEO surface: the sitemap
-- (public_sitemap_data), the per-article public detail endpoint (public_blog_post /
-- /api/public/blog) and Google's crawl of /blog?slug=... — no separate SEO plumbing needed.

alter table public.blog_posts
  add column if not exists is_news boolean not null default false,
  add column if not exists author_id uuid references public.profiles(id) on delete set null;

create index if not exists idx_blog_posts_news_created
  on public.blog_posts (is_news, created_at desc) where is_news = true;

create index if not exists idx_blog_posts_author_id
  on public.blog_posts (author_id);

-- Mirrors public.is_admin()'s shape/hardening (security definer, fixed search_path) so this
-- reads the same way anywhere else in the codebase that needs "is this caller a leader".
create or replace function public.is_platform_leader()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid())
      and platform_role in ('leader', 'coordinator')
  );
$$;

revoke all on function public.is_platform_leader() from public, anon;
grant execute on function public.is_platform_leader() to authenticated;

-- Additive PERMISSIVE policies — OR'd with the existing admin-only blog_posts_insert_admin /
-- _update_admin / _delete_admin policies (20260627_create_blog_posts.sql), which are left
-- untouched and keep giving admins full control over every row, news included.
--
-- A leader/coordinator may only ever touch a row that is (and, per WITH CHECK, stays) a news
-- item authored by themselves — they can never edit/delete another author's news, an evergreen
-- article, or flip is_news off to dodge this scope. Losing the leadership role revokes access
-- immediately: both USING and WITH CHECK re-evaluate is_platform_leader() live.
create policy blog_posts_insert_leadership on public.blog_posts
  for insert to authenticated
  with check (
    is_news = true
    and author_id = (select auth.uid())
    and (select public.is_platform_leader())
  );

create policy blog_posts_update_leadership on public.blog_posts
  for update to authenticated
  using (
    is_news = true
    and author_id = (select auth.uid())
    and (select public.is_platform_leader())
  )
  with check (
    is_news = true
    and author_id = (select auth.uid())
    and (select public.is_platform_leader())
  );

create policy blog_posts_delete_leadership on public.blog_posts
  for delete to authenticated
  using (
    is_news = true
    and author_id = (select auth.uid())
    and (select public.is_platform_leader())
  );
