-- Supabase Storage bucket for News Centre cover images (20260903120000_news_center.sql
-- built the table/RLS side of this feature; this is the storage side, per explicit product
-- requirement that news images live in Supabase Storage rather than the platform's usual
-- R2-backed /api/upload path).
--
-- Public bucket: a news article's cover image must be fetchable by an anonymous visitor and
-- by Google's crawler (the article itself is served through the public SEO surface —
-- public_blog_post()/ /api/public/blog — with no session), so the object URL cannot sit
-- behind Supabase Auth. This mirrors every other content-image bucket already in this project
-- (avatars, market, publicity) and the platform's existing self-hosted blog cover images.
--
-- `allowed_mime_types`/`file_size_limit` are enforced by Supabase Storage itself, not just
-- client-side — the real backstop behind the client-side magic-byte check in
-- uploadToSupabaseStorage() (src/lib/storage.ts).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'news', 'news', true,
  8388608, -- 8 MiB: generous for a single cover image, well under the platform's general 25MB cap
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 8388608,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];

-- Anyone (including anon/crawlers) can read a news image — same reasoning as the bucket's
-- `public = true` above; this policy is what actually makes GET work through the API/CDN path.
drop policy if exists "News images are publicly readable" on storage.objects;
create policy "News images are publicly readable"
  on storage.objects for select
  using (bucket_id = 'news');

-- Only an admin or a platform leader (national/city — see is_platform_leader(),
-- 20260903120000_news_center.sql) may upload, and only into their own user-id folder — the
-- same ownership convention used by the compliance-photos bucket (20260726000002). This is
-- the storage-side mirror of blog_posts_insert_leadership: without it, any authenticated user
-- could fill this bucket even though only a leader's blog_posts INSERT would ever succeed.
drop policy if exists "Leadership can upload news images" on storage.objects;
create policy "Leadership can upload news images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'news'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and ((select public.is_admin()) or (select public.is_platform_leader()))
  );

-- An author may delete their own news images; an admin may delete any. No UPDATE policy —
-- replacing a cover image uploads a new object rather than overwriting one in place.
drop policy if exists "Leadership can delete own news images" on storage.objects;
create policy "Leadership can delete own news images"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'news'
    and (
      (select public.is_admin())
      or ((storage.foldername(name))[1] = (select auth.uid())::text and (select public.is_platform_leader()))
    )
  );
