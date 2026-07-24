-- Add missing columns to business_profiles
ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS bio TEXT;
ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS logo_url TEXT;
ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS cover_url TEXT;
ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS categories TEXT[];
ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'pending';
ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT false;
ALTER TABLE public.business_profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
