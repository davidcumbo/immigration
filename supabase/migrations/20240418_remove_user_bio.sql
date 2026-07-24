-- Remove bio column from profiles table
ALTER TABLE public.profiles DROP COLUMN IF EXISTS bio;
