-- Allow anyone to view business profiles
-- This is necessary so that services can be linked to their providers publicly
DROP POLICY IF EXISTS "Anyone can view business profiles" ON public.business_profiles;
CREATE POLICY "Anyone can view business profiles" ON public.business_profiles
FOR SELECT USING (true);
