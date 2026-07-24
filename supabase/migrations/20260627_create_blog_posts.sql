-- Create blog_posts table if not exists
CREATE TABLE IF NOT EXISTS public.blog_posts (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    title TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    content TEXT NOT NULL,
    summary TEXT,
    cover_image TEXT,
    category TEXT DEFAULT 'Geral',
    author_name TEXT DEFAULT 'Equipe IMMIGRATION7',
    read_time INTEGER DEFAULT 5,
    is_published BOOLEAN DEFAULT true,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT now()
);

-- Enable RLS
ALTER TABLE public.blog_posts ENABLE ROW LEVEL SECURITY;

-- Drop existing policies if they exist
DROP POLICY IF EXISTS "Anyone can view published blog posts" ON public.blog_posts;
DROP POLICY IF EXISTS "Admin can manage blog posts" ON public.blog_posts;

-- Policies
CREATE POLICY "Anyone can view published blog posts" ON public.blog_posts FOR SELECT USING (true);
CREATE POLICY "Admin can manage blog posts" ON public.blog_posts FOR ALL USING (true);
