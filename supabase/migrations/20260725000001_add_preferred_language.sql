-- Add preferred_language column to profiles table
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS preferred_language VARCHAR(2) DEFAULT 'en';

-- Create index for efficient lookups
CREATE INDEX IF NOT EXISTS idx_profiles_preferred_language ON public.profiles(preferred_language);

-- Add comment for documentation
COMMENT ON COLUMN public.profiles.preferred_language IS 'User preferred language: en, pt, fr, or es. Defaults to en.';
