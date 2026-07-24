-- Migration to support Admin Panel enhancements
-- User deactivation and management
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'active';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS deactivated_until TIMESTAMP WITH TIME ZONE;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS deactivation_reason TEXT;

-- Business page deactivation
ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS deactivated_until TIMESTAMP WITH TIME ZONE;
ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS deactivation_reason TEXT;

-- Admin-User communication
CREATE TABLE IF NOT EXISTS public.admin_user_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  receiver_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  message TEXT NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Activation requests
CREATE TABLE IF NOT EXISTS public.activation_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  business_id UUID REFERENCES public.business_profiles(id) ON DELETE CASCADE,
  reason TEXT,
  status TEXT DEFAULT 'pending', -- pending, approved, rejected
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- RLS Policies for admin_user_messages
ALTER TABLE public.admin_user_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own messages with admin"
ON public.admin_user_messages FOR SELECT
TO authenticated
USING (
  auth.uid() = sender_id OR 
  auth.uid() = receiver_id OR
  EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin')
);

CREATE POLICY "Users can send messages to admin"
ON public.admin_user_messages FOR INSERT
TO authenticated
WITH CHECK (
  auth.uid() = sender_id OR
  EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin')
);

-- RLS Policies for activation_requests
ALTER TABLE public.activation_requests ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own activation requests"
ON public.activation_requests FOR SELECT
TO authenticated
USING (
  auth.uid() = user_id OR
  EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin')
);

CREATE POLICY "Users can create activation requests"
ON public.activation_requests FOR INSERT
TO authenticated
WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Admins can update activation requests"
ON public.activation_requests FOR UPDATE
TO authenticated
USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND role = 'admin'));

-- Ensure edximmigration7@gmail.com is admin (this would normally be done manually or via a bootstrap script)
-- For this environment, we'll assume the role is set in the profiles table.
