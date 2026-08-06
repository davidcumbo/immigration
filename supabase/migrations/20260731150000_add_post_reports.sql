-- Extend the existing chat-message reports table to also support reporting feed posts,
-- so the "i" button on PostCard feeds into the same admin "Denúncias" (reports) tab.
-- message_id was already nullable; post_id follows the same optional-FK shape.
ALTER TABLE public.reports
  ADD COLUMN IF NOT EXISTS post_id uuid REFERENCES public.posts(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_reports_post_id ON public.reports(post_id);
