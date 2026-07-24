-- Optimization for Sidebar Queries
-- Date: 2026-04-15

-- Index for fetching a user's groups efficiently
CREATE INDEX IF NOT EXISTS idx_group_members_user_id ON public.group_members(user_id);

-- Index for fetching services by business
CREATE INDEX IF NOT EXISTS idx_services_business_id ON public.services(business_id);

-- My Journey Indices
CREATE INDEX IF NOT EXISTS idx_journey_documents_user_id ON public.journey_documents(user_id);
CREATE INDEX IF NOT EXISTS idx_journey_expenses_user_id ON public.journey_expenses(user_id);
CREATE INDEX IF NOT EXISTS idx_journey_tasks_user_id ON public.journey_tasks(user_id);
CREATE INDEX IF NOT EXISTS idx_journey_notes_user_id ON public.journey_notes(user_id);

-- Community Indices
CREATE INDEX IF NOT EXISTS idx_community_groups_country_code ON public.community_groups(country_code);

-- Profile & Activity Indices
CREATE INDEX IF NOT EXISTS idx_saved_items_user_id ON public.saved_items(user_id);
CREATE INDEX IF NOT EXISTS idx_bookings_user_id ON public.bookings(user_id);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles(role);
