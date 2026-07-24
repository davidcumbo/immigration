-- Migration to handle group membership and limits
-- Date: 2026-04-10

-- 1. Ensure group_members table exists with proper constraints
CREATE TABLE IF NOT EXISTS public.group_members (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    group_id UUID REFERENCES public.community_groups(id) ON DELETE CASCADE NOT NULL,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    role TEXT DEFAULT 'member', -- member, moderator, admin
    joined_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(group_id, user_id)
);

-- 2. Enable RLS
ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;

-- 3. RLS Policies
DROP POLICY IF EXISTS "Anyone can view group members" ON public.group_members;
CREATE POLICY "Anyone can view group members" ON public.group_members FOR SELECT USING (true);

DROP POLICY IF EXISTS "Users can join groups" ON public.group_members;
CREATE POLICY "Users can join groups" ON public.group_members FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can leave groups" ON public.group_members;
CREATE POLICY "Users can leave groups" ON public.group_members FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- 4. Trigger to enforce 20 groups limit
CREATE OR REPLACE FUNCTION public.check_group_limit()
RETURNS TRIGGER AS $$
DECLARE
    group_count INTEGER;
BEGIN
    SELECT count(*) INTO group_count
    FROM public.group_members
    WHERE user_id = NEW.user_id;

    IF group_count >= 20 THEN
        RAISE EXCEPTION 'Você atingiu o limite máximo de 20 grupos. Saia de algum grupo para entrar em um novo.';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS tr_check_group_limit ON public.group_members;
CREATE TRIGGER tr_check_group_limit
BEFORE INSERT ON public.group_members
FOR EACH ROW EXECUTE FUNCTION public.check_group_limit();

-- 5. Index for performance
CREATE INDEX IF NOT EXISTS idx_group_members_user_id ON public.group_members(user_id);
CREATE INDEX IF NOT EXISTS idx_group_members_group_id ON public.group_members(group_id);
