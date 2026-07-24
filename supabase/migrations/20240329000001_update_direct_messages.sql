-- Update direct_messages table to include business_id
ALTER TABLE public.direct_messages 
ADD COLUMN IF NOT EXISTS business_id UUID REFERENCES public.business_profiles(id) ON DELETE SET NULL;

-- Update RLS policies for direct_messages to allow access based on business_id if needed
-- (The existing policies based on sender_id and receiver_id should already cover the owner)

-- Add index for performance
CREATE INDEX IF NOT EXISTS idx_direct_messages_business_id ON public.direct_messages(business_id);
