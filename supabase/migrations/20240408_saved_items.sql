
-- Create saved_items table to handle various types of saved content
CREATE TABLE IF NOT EXISTS public.saved_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  post_id UUID REFERENCES public.posts(id) ON DELETE CASCADE,
  job_id UUID REFERENCES public.jobs(id) ON DELETE CASCADE,
  accommodation_id UUID REFERENCES public.accommodations(id) ON DELETE CASCADE,
  message_id UUID REFERENCES public.messages(id) ON DELETE CASCADE,
  direct_message_id UUID REFERENCES public.direct_messages(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN ('post', 'job', 'accommodation', 'message', 'direct_message')),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
  
  -- Ensure only one item is referenced per row and matches item_type
  CONSTRAINT single_item_check CHECK (
    (item_type = 'post' AND post_id IS NOT NULL AND job_id IS NULL AND accommodation_id IS NULL AND message_id IS NULL AND direct_message_id IS NULL) OR
    (item_type = 'job' AND post_id IS NULL AND job_id IS NOT NULL AND accommodation_id IS NULL AND message_id IS NULL AND direct_message_id IS NULL) OR
    (item_type = 'accommodation' AND post_id IS NULL AND job_id IS NULL AND accommodation_id IS NOT NULL AND message_id IS NULL AND direct_message_id IS NULL) OR
    (item_type = 'message' AND post_id IS NULL AND job_id IS NULL AND accommodation_id IS NULL AND message_id IS NOT NULL AND direct_message_id IS NULL) OR
    (item_type = 'direct_message' AND post_id IS NULL AND job_id IS NULL AND accommodation_id IS NULL AND message_id IS NULL AND direct_message_id IS NOT NULL)
  )
);

-- Add unique constraints to prevent duplicate saves for the same user and item
-- We use partial unique indexes to allow multiple NULLs in other columns
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_user_post ON public.saved_items (user_id, post_id) WHERE post_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_user_job ON public.saved_items (user_id, job_id) WHERE job_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_user_accommodation ON public.saved_items (user_id, accommodation_id) WHERE accommodation_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_user_message ON public.saved_items (user_id, message_id) WHERE message_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_user_direct_message ON public.saved_items (user_id, direct_message_id) WHERE direct_message_id IS NOT NULL;

-- Enable RLS
ALTER TABLE public.saved_items ENABLE ROW LEVEL SECURITY;

-- Policies
DROP POLICY IF EXISTS "Users can view their own saved items" ON public.saved_items;
CREATE POLICY "Users can view their own saved items"
  ON public.saved_items FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can save items" ON public.saved_items;
CREATE POLICY "Users can save items"
  ON public.saved_items FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can unsave items" ON public.saved_items;
CREATE POLICY "Users can unsave items"
  ON public.saved_items FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);
