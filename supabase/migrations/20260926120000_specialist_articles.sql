-- Specialist-authored articles: lets a professional (owner of an ACTIVE business_profiles
-- row -- what the platform calls a "specialist") publish evergreen blog articles, reusing
-- the `blog_posts` table and the exact shape of the News Centre's leadership policies
-- (20260903120000_news_center.sql) rather than forking a parallel system.
--
-- The symmetry is deliberate and total:
--   leaders  -> is_news = true  rows they authored   (blog_posts_*_leadership)
--   specialists -> is_news = false rows they authored (blog_posts_*_specialist, here)
-- Admins keep full control over every row through the untouched blog_posts_*_admin
-- policies; all of these are PERMISSIVE, so they OR together.
--
-- Like the News Centre, there is NO draft/approval workflow: the article is published the
-- moment its author creates it. `is_published` stays available for an admin to unpublish
-- something after the fact.
--
-- WHY status = 'active' AND NOT merely "owns a business_profiles row": business registration
-- is self-serve (RegisterBusinessPage inserts status 'pending', is_verified false, and the
-- enforce_business_moderation trigger coerces a non-admin's attempt to self-approve). Gating
-- on ownership alone would therefore make article publishing -- which lands straight on the
-- public SEO surface (public_blog_post / the sitemap / Google) with no moderation step --
-- reachable by any signed-up user who fills in the register-a-business form. Requiring an
-- admin-approved business keeps the trust signal equivalent to the leader/coordinator
-- platform_role the News Centre requires. All 10 existing business profiles are already
-- 'active', so this excludes nobody who has a page today.

-- Mirrors public.is_platform_leader()'s shape (security definer, stable, fixed search_path)
-- so "is this caller a publishing specialist" reads the same way everywhere else.
-- Distinct from hub_owned_business_id(), which answers "which business do I own" for the
-- Professional Hub's RPCs and deliberately ignores status.
create or replace function public.is_active_specialist()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.business_profiles
    where owner_id = (select auth.uid())
      and status = 'active'
  );
$$;

revoke all on function public.is_active_specialist() from public, anon;
grant execute on function public.is_active_specialist() to authenticated;

-- A specialist may only ever touch a row that is (and, per WITH CHECK, stays) an article
-- authored by themselves: never another author's article, never a news item, and never by
-- flipping is_news on to escape this scope. Losing the active business revokes access
-- immediately -- both USING and WITH CHECK re-evaluate is_active_specialist() live.
drop policy if exists blog_posts_insert_specialist on public.blog_posts;
create policy blog_posts_insert_specialist on public.blog_posts
  for insert to authenticated
  with check (
    is_news = false
    and author_id = (select auth.uid())
    and (select public.is_active_specialist())
  );

drop policy if exists blog_posts_update_specialist on public.blog_posts;
create policy blog_posts_update_specialist on public.blog_posts
  for update to authenticated
  using (
    is_news = false
    and author_id = (select auth.uid())
    and (select public.is_active_specialist())
  )
  with check (
    is_news = false
    and author_id = (select auth.uid())
    and (select public.is_active_specialist())
  );

drop policy if exists blog_posts_delete_specialist on public.blog_posts;
create policy blog_posts_delete_specialist on public.blog_posts
  for delete to authenticated
  using (
    is_news = false
    and author_id = (select auth.uid())
    and (select public.is_active_specialist())
  );

-- Storage side. Article covers go through the same ImageUpload + uploadToSupabaseStorage
-- path as news covers, into the same public `news` bucket (20260903150000) -- one bucket,
-- one set of mime/size limits, one CDN behaviour for every blog_posts cover image. The
-- bucket's name is historical; its contents are blog cover images of both kinds.
--
-- Additive policies rather than an edit of "Leadership can upload news images": permissive
-- policies OR together, so the leadership rules stay exactly as they were.
drop policy if exists "Specialists can upload article images" on storage.objects;
create policy "Specialists can upload article images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'news'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select public.is_active_specialist())
  );

-- An author may delete their own cover images; admins already may delete any (see the
-- leadership delete policy). No UPDATE policy -- replacing a cover uploads a new object.
drop policy if exists "Specialists can delete own article images" on storage.objects;
create policy "Specialists can delete own article images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'news'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and (select public.is_active_specialist())
  );
