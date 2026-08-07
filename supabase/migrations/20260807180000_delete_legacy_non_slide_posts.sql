-- One-time cleanup, owner's explicit request (session 2026-08-07): remove every
-- post in the main feed that is neither a slide post nor a YouTube video post.
--
-- "Slide post" is defined strictly as a post with at least one real row in
-- post_slides (created via the slide editor) — deliberately NOT the read-time
-- fallback that derives a single display slide from `content` for pre-slide-era
-- posts (see resolvePostSlides() in src/lib/postSlides.ts). That fallback is
-- exactly what this cleanup is removing: "no post_slides rows" means the post
-- predates the slide editor, even though it currently renders as if it had one.
--
-- "YouTube video post" mirrors the same two signals the app itself checks:
-- youtube_url is set, OR a YouTube link is embedded in content (same shape as
-- extractYouTubeUrl() in src/lib/utils.ts).
--
-- Scope: only public.posts (profile posts and business posts share this table).
-- Turismo content (turismo_journeys / turismo posts) is a separate table and
-- model with no slide concept — explicitly NOT touched by this migration.
--
-- Cascade: post_slides, comments, stamps, saves, and post_community_groups rows
-- for these posts are FK-cascaded away. post_reports.post_id is FK SET NULL
-- (see the delete handler comment in src/components/PostCard.tsx), so any
-- moderation history on a deleted post survives the post itself.
--
-- Applied 2026-08-07 against the live DB. Preview at the time matched exactly
-- one row: id 098a91e2-9588-4d5a-a045-9811762db7ee, a rejected business post
-- with content "olaaaaaa", no title, no image. Platform-wide context at the
-- time: 7 posts total (4 slide, 2 video, 1 neither); 6 remain, 0 still match.

select count(*) as posts_to_delete
from public.posts p
where not exists (select 1 from public.post_slides ps where ps.post_id = p.id)
  and p.youtube_url is null
  and (
    p.content is null
    or p.content !~* 'https?://(www\.)?(youtube\.com/(watch\?v=|embed/|shorts/)|youtu\.be/)[A-Za-z0-9_-]{11}'
  );

delete from public.posts p
where not exists (select 1 from public.post_slides ps where ps.post_id = p.id)
  and p.youtube_url is null
  and (
    p.content is null
    or p.content !~* 'https?://(www\.)?(youtube\.com/(watch\?v=|embed/|shorts/)|youtu\.be/)[A-Za-z0-9_-]{11}'
  );
