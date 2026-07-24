-- ===============================================================
-- FIX PROFILE COLUMNS AND TRIGGER
-- ===============================================================

-- 1. Ensure columns exist in profiles table
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS continent TEXT;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS country TEXT;

-- 2. Update the trigger function to handle metadata correctly
-- This ensures that when a new user signs up, their metadata is correctly mapped to the profile
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, avatar_url, role, continent, country)
  VALUES (
    new.id,
    COALESCE(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', ''),
    new.raw_user_meta_data->>'avatar_url',
    'user',
    new.raw_user_meta_data->>'continent',
    new.raw_user_meta_data->>'country'
  );
  RETURN new;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 3. Update existing profiles with data from auth.users metadata
-- This fixes profiles for users who signed up before the columns/trigger were updated
UPDATE public.profiles p
SET 
  full_name = COALESCE(p.full_name, u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name'),
  avatar_url = COALESCE(p.avatar_url, u.raw_user_meta_data->>'avatar_url'),
  continent = COALESCE(p.continent, u.raw_user_meta_data->>'continent'),
  country = COALESCE(p.country, u.raw_user_meta_data->>'country')
FROM auth.users u
WHERE p.id = u.id;
