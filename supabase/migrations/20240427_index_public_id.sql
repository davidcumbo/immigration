-- Create a high-performance index for public_id searches on business profiles
CREATE INDEX IF NOT EXISTS idx_business_profiles_public_id ON public.business_profiles (public_id);
