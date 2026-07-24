-- Add public_id column to business_profiles
ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS public_id TEXT UNIQUE;

-- Update existing profiles with a generated public_id if they don't have one
UPDATE public.business_profiles 
SET public_id = 'EDXIMMIG-USR-' || upper(substring(id::text from 1 for 6))
WHERE public_id IS NULL;
