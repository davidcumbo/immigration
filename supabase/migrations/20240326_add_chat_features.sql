-- Add is_read and reply_to_id to admin_user_messages
ALTER TABLE public.admin_user_messages ADD COLUMN IF NOT EXISTS is_read BOOLEAN DEFAULT false;
ALTER TABLE public.admin_user_messages ADD COLUMN IF NOT EXISTS reply_to_id UUID REFERENCES public.admin_user_messages(id) ON DELETE SET NULL;
ALTER TABLE public.admin_user_messages ADD COLUMN IF NOT EXISTS image_url TEXT;
