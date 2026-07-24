-- Add available_days to services table
ALTER TABLE public.services ADD COLUMN IF NOT EXISTS available_days TEXT[] DEFAULT '{}';
