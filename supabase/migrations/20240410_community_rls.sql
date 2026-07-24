-- RLS Policies for Community Groups and Messages
-- Restricting access to authenticated users only
-- Date: 2026-04-10

-- 1. Enable RLS on relevant tables
ALTER TABLE public.community_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

-- 2. Policies for community_groups
-- Allow authenticated users to view groups
DROP POLICY IF EXISTS "Anyone can view community groups" ON public.community_groups;
DROP POLICY IF EXISTS "Authenticated users can view community groups" ON public.community_groups;
CREATE POLICY "Authenticated users can view community groups" 
ON public.community_groups FOR SELECT 
TO authenticated 
USING (true);

-- Allow only admins to insert/update/delete groups
DROP POLICY IF EXISTS "Admins can manage community groups" ON public.community_groups;
CREATE POLICY "Admins can manage community groups" 
ON public.community_groups FOR ALL 
TO authenticated 
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- 3. Policies for messages (Chat)
-- Allow authenticated users to read messages
DROP POLICY IF EXISTS "Authenticated users can view messages" ON public.messages;
DROP POLICY IF EXISTS "Authenticated users manage messages" ON public.messages;
CREATE POLICY "Authenticated users can view messages" 
ON public.messages FOR SELECT 
TO authenticated 
USING (true);

-- Allow authenticated users to send messages (must match their own UID)
DROP POLICY IF EXISTS "Authenticated users can insert messages" ON public.messages;
CREATE POLICY "Authenticated users can insert messages" 
ON public.messages FOR INSERT 
TO authenticated 
WITH CHECK (auth.uid() = sender_id);

-- Allow users to delete their own messages, or admins to delete any
DROP POLICY IF EXISTS "Users can delete their own messages" ON public.messages;
CREATE POLICY "Users can delete their own messages" 
ON public.messages FOR DELETE 
TO authenticated 
USING (auth.uid() = sender_id OR public.is_admin());

-- Allow users to update their own messages (e.g. editing text)
DROP POLICY IF EXISTS "Users can update their own messages" ON public.messages;
CREATE POLICY "Users can update their own messages" 
ON public.messages FOR UPDATE 
TO authenticated 
USING (auth.uid() = sender_id)
WITH CHECK (auth.uid() = sender_id);
