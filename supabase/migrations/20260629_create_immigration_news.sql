-- Create immigration_news table if not exists
CREATE TABLE IF NOT EXISTS public.immigration_news (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    title TEXT NOT NULL,
    summary TEXT,
    content TEXT NOT NULL,
    cover_image TEXT,
    source_name TEXT DEFAULT 'IMMIGRATION7 News',
    source_url TEXT,
    category TEXT DEFAULT 'Imigração',
    is_published BOOLEAN DEFAULT true,
    published_at TIMESTAMP WITH TIME ZONE DEFAULT now(),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.immigration_news ENABLE ROW LEVEL SECURITY;

-- Drop existing policies if they exist
DROP POLICY IF EXISTS "Anyone can view published news" ON public.immigration_news;
DROP POLICY IF EXISTS "Admin can manage news" ON public.immigration_news;

-- Policies
CREATE POLICY "Anyone can view published news" ON public.immigration_news FOR SELECT USING (true);
CREATE POLICY "Admin can manage news" ON public.immigration_news FOR ALL USING (true);
