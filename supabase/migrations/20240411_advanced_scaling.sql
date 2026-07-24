-- Advanced Scaling and Security Hardening Migration
-- Date: 2026-04-11
-- Focus: Performance (Pagination, Indices), Security (Audit, RLS), Robustness (Atomic Reactions)

-- Enable necessary extensions
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 1. Atomic Reactions for Turismo
-- Instead of just incrementing a counter, we track who reacted to prevent double-voting
CREATE TABLE IF NOT EXISTS public.turismo_reactions (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    post_id UUID REFERENCES public.turismo_posts(id) ON DELETE CASCADE NOT NULL,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(post_id, user_id)
);

ALTER TABLE public.turismo_reactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view reactions" ON public.turismo_reactions FOR SELECT USING (true);
CREATE POLICY "Authenticated users can react" ON public.turismo_reactions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can remove their reaction" ON public.turismo_reactions FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- Update RPC to be atomic and use the reactions table
CREATE OR REPLACE FUNCTION public.increment_turismo_reactions(p_post_id UUID)
RETURNS VOID AS $$
BEGIN
    INSERT INTO public.turismo_reactions (post_id, user_id)
    VALUES (p_post_id, auth.uid())
    ON CONFLICT (post_id, user_id) DO NOTHING;
    
    -- Update the counter for performance (denormalization)
    UPDATE public.turismo_posts
    SET reactions_count = (SELECT count(*) FROM public.turismo_reactions WHERE post_id = p_post_id)
    WHERE id = p_post_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 2. Cursor-based Pagination for Turismo
-- Standard OFFSET pagination is O(N), cursor-based is O(1)
CREATE OR REPLACE FUNCTION public.get_paginated_turismo_posts(
    p_cursor TIMESTAMPTZ DEFAULT NULL,
    p_limit INT DEFAULT 10
)
RETURNS TABLE (
    id UUID,
    user_id UUID,
    media_url TEXT,
    description TEXT,
    created_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    reactions_count INT,
    views_count INT,
    full_name TEXT,
    avatar_url TEXT
) AS $$
BEGIN
    RETURN QUERY
    SELECT 
        tp.id, tp.user_id, tp.media_url, tp.description, tp.created_at, tp.expires_at, 
        tp.reactions_count, tp.views_count,
        p.full_name, p.avatar_url
    FROM public.turismo_posts tp
    LEFT JOIN public.profiles p ON p.id = tp.user_id
    WHERE (p_cursor IS NULL OR tp.created_at < p_cursor)
    AND tp.expires_at > NOW()
    ORDER BY tp.created_at DESC
    LIMIT p_limit;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 3. Audit Log System
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    table_name TEXT NOT NULL,
    record_id UUID NOT NULL,
    action TEXT NOT NULL, -- INSERT, UPDATE, DELETE
    old_data JSONB,
    new_data JSONB,
    user_id UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins can view audit logs" ON public.audit_logs FOR SELECT USING (public.is_admin());

-- Generic Audit Trigger Function
CREATE OR REPLACE FUNCTION public.process_audit_log()
RETURNS TRIGGER AS $$
BEGIN
    IF (TG_OP = 'DELETE') THEN
        INSERT INTO public.audit_logs (table_name, record_id, action, old_data, user_id)
        VALUES (TG_TABLE_NAME, OLD.id, TG_OP, to_jsonb(OLD), auth.uid());
        RETURN OLD;
    ELSIF (TG_OP = 'UPDATE') THEN
        INSERT INTO public.audit_logs (table_name, record_id, action, old_data, new_data, user_id)
        VALUES (TG_TABLE_NAME, NEW.id, TG_OP, to_jsonb(OLD), to_jsonb(NEW), auth.uid());
        RETURN NEW;
    ELSIF (TG_OP = 'INSERT') THEN
        INSERT INTO public.audit_logs (table_name, record_id, action, new_data, user_id)
        VALUES (TG_TABLE_NAME, NEW.id, TG_OP, to_jsonb(NEW), auth.uid());
        RETURN NEW;
    END IF;
    RETURN NULL;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Apply audit to sensitive tables
DROP TRIGGER IF EXISTS tr_audit_business_profiles ON public.business_profiles;
CREATE TRIGGER tr_audit_business_profiles
AFTER INSERT OR UPDATE OR DELETE ON public.business_profiles
FOR EACH ROW EXECUTE FUNCTION public.process_audit_log();

DROP TRIGGER IF EXISTS tr_audit_bookings ON public.bookings;
CREATE TRIGGER tr_audit_bookings
AFTER UPDATE OR DELETE ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.process_audit_log();

-- 4. Search Optimization (Full-Text Search)
-- Add GIN indexes for fast text searching
CREATE INDEX IF NOT EXISTS idx_business_profiles_name_trgm ON public.business_profiles USING gin (business_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_posts_content_trgm ON public.posts USING gin (content gin_trgm_ops);

-- 5. Idempotency for Bookings
-- Add dedupe_key to bookings to prevent double-submission from frontend
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS dedupe_key TEXT UNIQUE;

-- 6. Maintenance & Performance
-- Ensure we have an index on created_at for all paginated tables
CREATE INDEX IF NOT EXISTS idx_posts_created_at ON public.posts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_turismo_posts_created_at ON public.turismo_posts(created_at DESC);

-- 7. Security: Restrict direct profile role updates
-- (Already partially handled in 20240410, but let's be explicit)
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile" ON public.profiles
    FOR UPDATE TO authenticated
    USING (auth.uid() = id)
    WITH CHECK (
        auth.uid() = id AND 
        (CASE WHEN role IS DISTINCT FROM (SELECT role FROM public.profiles WHERE id = auth.uid()) THEN false ELSE true END)
    );
