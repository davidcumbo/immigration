-- Create turismo_posts table
CREATE TABLE IF NOT EXISTS public.turismo_posts (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    media_url TEXT NOT NULL,
    description TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '2 days'),
    reactions_count INTEGER DEFAULT 0,
    views_count INTEGER DEFAULT 0
);

-- Enable RLS
ALTER TABLE public.turismo_posts ENABLE ROW LEVEL SECURITY;

-- Policies
CREATE POLICY "Anyone can view turismo posts" 
ON public.turismo_posts FOR SELECT 
USING (expires_at > NOW());

CREATE POLICY "Authenticated users can post to turismo" 
ON public.turismo_posts FOR INSERT 
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete their own turismo posts" 
ON public.turismo_posts FOR DELETE 
USING (auth.uid() = user_id);

-- Create storage bucket for turismo photos if it doesn't exist
-- Note: Storage buckets are usually managed via the dashboard or API, 
-- but we can assume 'turismo-photos' bucket exists or create it via code.
