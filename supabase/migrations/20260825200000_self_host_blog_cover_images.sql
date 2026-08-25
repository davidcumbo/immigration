-- Self-hosts blog_posts.cover_image: swaps the 8 hotlinked images.unsplash.com URLs
-- (reused across all 56 seeded articles) for locally-bundled /blog-covers/*.webp
-- assets, cached immutably via public/_headers. Reason: photo-1580872851458-406a4bc6aa64
-- (the most-reused of the 8) returned a hard 404 from Unsplash when checked on
-- 2026-08-25, silently breaking the cover image on 8 published articles. Self-hosting
-- removes the dependency on Unsplash's availability/URL stability entirely and lets us
-- set our own far-future Cache-Control instead of whatever Unsplash sends. The dead
-- photo is remapped to /blog-covers/passport-travel.webp rather than a fresh external
-- URL, so no new external dependency is introduced.

UPDATE public.blog_posts SET cover_image = '/blog-covers/documents-desk.webp'
WHERE cover_image = 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?q=80&w=1200';

UPDATE public.blog_posts SET cover_image = '/blog-covers/passport-travel.webp'
WHERE cover_image = 'https://images.unsplash.com/photo-1502602898657-3e91760cbb34?q=80&w=1200';

UPDATE public.blog_posts SET cover_image = '/blog-covers/office-work.webp'
WHERE cover_image = 'https://images.unsplash.com/photo-1517090504586-fde19ea6066f?q=80&w=1200';

UPDATE public.blog_posts SET cover_image = '/blog-covers/city-golden-hour.webp'
WHERE cover_image = 'https://images.unsplash.com/photo-1539650116574-8efeb43e2750?q=80&w=1200';

UPDATE public.blog_posts SET cover_image = '/blog-covers/graduation-books.webp'
WHERE cover_image = 'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?q=80&w=1200';

-- Dead on Unsplash (404) as of 2026-08-25 — remapped to an existing local asset
-- instead of a new external URL.
UPDATE public.blog_posts SET cover_image = '/blog-covers/passport-travel.webp'
WHERE cover_image = 'https://images.unsplash.com/photo-1580872851458-406a4bc6aa64?q=80&w=1200';

UPDATE public.blog_posts SET cover_image = '/blog-covers/house-keys.webp'
WHERE cover_image = 'https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?q=80&w=1200';

UPDATE public.blog_posts SET cover_image = '/blog-covers/airplane-travel.webp'
WHERE cover_image = 'https://images.unsplash.com/photo-1436491865332-7a61a109cc05?q=80&w=1200';
