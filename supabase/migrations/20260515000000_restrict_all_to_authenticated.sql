
-- Migration: Restrict all public access to authenticated users
-- Date: 2026-05-15

-- 1. Revoke Function Execution from Anon
REVOKE EXECUTE ON FUNCTION public.get_paginated_turismo_posts(TIMESTAMPTZ, INT) FROM anon;
REVOKE EXECUTE ON FUNCTION public.increment_turismo_views(UUID) FROM anon;

-- 2. Tables RLS Updates

-- Business Profiles
DROP POLICY IF EXISTS "Anyone can view business profiles" ON public.business_profiles;
CREATE POLICY "Authenticated users can view business profiles" ON public.business_profiles FOR SELECT TO authenticated USING (auth.role() = 'authenticated');

-- Posts
DROP POLICY IF EXISTS "Anyone can view posts" ON public.posts;
CREATE POLICY "Authenticated users can view posts" ON public.posts FOR SELECT TO authenticated USING (auth.role() = 'authenticated');

-- Services
DROP POLICY IF EXISTS "Anyone can view services" ON public.services;
CREATE POLICY "Authenticated users can view services" ON public.services FOR SELECT TO authenticated USING (auth.role() = 'authenticated');

-- Comments
DROP POLICY IF EXISTS "Qualquer pessoa pode ver comentários" ON public.comments;
CREATE POLICY "Authenticated users can view comments" ON public.comments FOR SELECT TO authenticated USING (auth.role() = 'authenticated');

-- Stamps (Likes)
DROP POLICY IF EXISTS "Qualquer pessoa pode ver carimbos" ON public.stamps;
CREATE POLICY "Authenticated users can view stamps" ON public.stamps FOR SELECT TO authenticated USING (auth.role() = 'authenticated');

-- Turismo Posts
DROP POLICY IF EXISTS "Anyone can view turismo posts" ON public.turismo_posts;
CREATE POLICY "Authenticated users can view turismo posts" ON public.turismo_posts FOR SELECT TO authenticated USING (auth.role() = 'authenticated');

-- Continents
DROP POLICY IF EXISTS "Anyone can view continents" ON public.continents;
CREATE POLICY "Authenticated users can view continents" ON public.continents FOR SELECT TO authenticated USING (auth.role() = 'authenticated');

-- Countries
DROP POLICY IF EXISTS "Anyone can view countries" ON public.countries;
CREATE POLICY "Authenticated users can view countries" ON public.countries FOR SELECT TO authenticated USING (auth.role() = 'authenticated');

-- Profiles
DROP POLICY IF EXISTS "Anyone can view profiles" ON public.profiles;
DROP POLICY IF EXISTS "Authenticated users can view profiles" ON public.profiles;
CREATE POLICY "Authenticated users can view profiles" ON public.profiles FOR SELECT TO authenticated USING (auth.role() = 'authenticated');

-- Turismo Reactions
DROP POLICY IF EXISTS "Anyone can view reactions" ON public.turismo_reactions;
CREATE POLICY "Authenticated users can view reactions" ON public.turismo_reactions FOR SELECT TO authenticated USING (auth.role() = 'authenticated');

-- Group Members
DROP POLICY IF EXISTS "Anyone can view group members" ON public.group_members;
CREATE POLICY "Authenticated users can view group members" ON public.group_members FOR SELECT TO authenticated USING (auth.role() = 'authenticated');

-- Community Groups
DROP POLICY IF EXISTS "Anyone can view community groups" ON public.community_groups;
DROP POLICY IF EXISTS "Authenticated users can view community groups" ON public.community_groups;
CREATE POLICY "Authenticated users can view community groups" ON public.community_groups FOR SELECT TO authenticated USING (auth.role() = 'authenticated');

-- Messages
DROP POLICY IF EXISTS "Authenticated users can view messages" ON public.messages;
CREATE POLICY "Authenticated users can view messages" ON public.messages FOR SELECT TO authenticated USING (auth.role() = 'authenticated');

-- Accommodations & Jobs (Using DO block to handle conditional existence)
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'accommodations') THEN
        ALTER TABLE public.accommodations ENABLE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS "Anyone can view accommodations" ON public.accommodations;
        CREATE POLICY "Authenticated users can view accommodations" ON public.accommodations FOR SELECT TO authenticated USING (auth.role() = 'authenticated');
    END IF;

    IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'jobs') THEN
        ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS "Anyone can view jobs" ON public.jobs;
        CREATE POLICY "Authenticated users can view jobs" ON public.jobs FOR SELECT TO authenticated USING (auth.role() = 'authenticated');
    END IF;
END $$;

-- 3. Storage Buckets Updates

-- Update existing buckets to not be public
UPDATE storage.buckets SET public = false WHERE id IN ('avatars', 'chat_images', 'message-images', 'accommodation-photos', 'posts', 'turismo-photos', 'publicity');

-- Re-create policies for authenticated users only
-- First drop any potential public SELECT policies
DROP POLICY IF EXISTS "Public Access" ON storage.objects;
DROP POLICY IF EXISTS "Public Access to chat images" ON storage.objects;
DROP POLICY IF EXISTS "Public Access to message images" ON storage.objects;
DROP POLICY IF EXISTS "Public Access to accommodation photos" ON storage.objects;
DROP POLICY IF EXISTS "Public Access to posts" ON storage.objects;
DROP POLICY IF EXISTS "Public Access to turismo photos" ON storage.objects;
DROP POLICY IF EXISTS "Public Access to publicity" ON storage.objects;
DROP POLICY IF EXISTS "Anyone can view images" ON storage.objects;

-- Create authenticated SELECT policies
CREATE POLICY "Authenticated users view avatars" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'avatars');
CREATE POLICY "Authenticated users view chat images" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'chat_images');
CREATE POLICY "Authenticated users view message images" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'message-images');
CREATE POLICY "Authenticated users view accommodation photos" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'accommodation-photos');
CREATE POLICY "Authenticated users view posts images" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'posts');
CREATE POLICY "Authenticated users view turismo photos" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'turismo-photos');
CREATE POLICY "Authenticated users view publicity images" ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'publicity');
