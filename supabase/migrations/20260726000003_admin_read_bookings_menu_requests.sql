-- ============================================================================
-- Migration: admin read access to bookings and service requests
-- Created At: 2026-07-26
--
-- The admin business detail panel shows a business's bookings and menu/service
-- requests. Both tables were readable only by the customer who created the row or
-- by the business owner, so the panel rendered empty for an admin. This adds
-- read-only visibility for admins; every existing write policy is untouched.
-- ============================================================================

DROP POLICY IF EXISTS "Admins can view all bookings" ON public.bookings;
CREATE POLICY "Admins can view all bookings"
    ON public.bookings FOR SELECT TO authenticated
    USING ((select public.is_admin()));

DROP POLICY IF EXISTS "Admins can view all menu requests" ON public.menu_requests;
CREATE POLICY "Admins can view all menu requests"
    ON public.menu_requests FOR SELECT TO authenticated
    USING ((select public.is_admin()));

NOTIFY pgrst, 'reload schema';
