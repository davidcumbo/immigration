-- RLS Policies for Business Notifications
-- Date: 2026-04-10

-- 1. Update RLS policies for notifications to allow business owners to see notifications for their business
DROP POLICY IF EXISTS "Business owners can view business notifications" ON public.notifications;
CREATE POLICY "Business owners can view business notifications" ON public.notifications
FOR SELECT TO authenticated
USING (
    auth.uid() = user_id OR 
    EXISTS (
        SELECT 1 FROM public.business_profiles
        WHERE business_profiles.id = notifications.business_id
        AND business_profiles.owner_id = auth.uid()
    )
);

-- 2. Allow business owners to mark business notifications as read
DROP POLICY IF EXISTS "Business owners can update business notifications" ON public.notifications;
CREATE POLICY "Business owners can update business notifications" ON public.notifications
FOR UPDATE TO authenticated
USING (
    auth.uid() = user_id OR 
    EXISTS (
        SELECT 1 FROM public.business_profiles
        WHERE business_profiles.id = notifications.business_id
        AND business_profiles.owner_id = auth.uid()
    )
)
WITH CHECK (
    auth.uid() = user_id OR 
    EXISTS (
        SELECT 1 FROM public.business_profiles
        WHERE business_profiles.id = notifications.business_id
        AND business_profiles.owner_id = auth.uid()
    )
);

-- 3. Allow business owners to delete business notifications
DROP POLICY IF EXISTS "Business owners can delete business notifications" ON public.notifications;
CREATE POLICY "Business owners can delete business notifications" ON public.notifications
FOR DELETE TO authenticated
USING (
    auth.uid() = user_id OR 
    EXISTS (
        SELECT 1 FROM public.business_profiles
        WHERE business_profiles.id = notifications.business_id
        AND business_profiles.owner_id = auth.uid()
    )
);
