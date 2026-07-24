-- Add continent and country to business_profiles
ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS continent TEXT;
ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS country TEXT;
