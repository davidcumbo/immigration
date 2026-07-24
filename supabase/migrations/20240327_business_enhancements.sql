-- Add image_url to posts
ALTER TABLE public.posts ADD COLUMN IF NOT EXISTS image_url TEXT;

-- Add currency to services
ALTER TABLE public.services ADD COLUMN IF NOT EXISTS currency TEXT DEFAULT 'EUR';

-- Ensure bookings has status
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'pending';

-- Create notifications table
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
    business_id UUID REFERENCES public.business_profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    type TEXT NOT NULL, -- 'booking_request', 'booking_confirmed', 'booking_cancelled', 'reminder'
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Enable RLS on notifications
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Policy: Users can see their own notifications
CREATE POLICY "Users can view their own notifications"
ON public.notifications FOR SELECT
TO authenticated
USING (auth.uid() = user_id);

-- Policy: Business owners can see notifications for their business
CREATE POLICY "Business owners can view their business notifications"
ON public.notifications FOR SELECT
TO authenticated
USING (
    EXISTS (
        SELECT 1 FROM public.business_profiles
        WHERE id = notifications.business_id
        AND owner_id = auth.uid()
    )
);

-- Policy: System can insert notifications
CREATE POLICY "System can insert notifications"
ON public.notifications FOR INSERT
TO authenticated
WITH CHECK (true);
