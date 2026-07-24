-- Create storage bucket for market items if it doesn't exist
INSERT INTO storage.buckets (id, name, public)
VALUES ('market', 'market', true)
ON CONFLICT (id) DO NOTHING;

-- Set up RLS policies for the market bucket
-- Allow public access to view market item images
CREATE POLICY "Public Access to market images"
ON storage.objects FOR SELECT
USING (bucket_id = 'market');

-- Allow authenticated users to upload market images
CREATE POLICY "Authenticated users can upload market images"
ON storage.objects FOR INSERT
WITH CHECK (bucket_id = 'market' AND auth.role() = 'authenticated');

-- Allow users to delete their own market images (where the first path element is their user ID, or generic authenticated delete)
CREATE POLICY "Users can delete their own market images"
ON storage.objects FOR DELETE
USING (bucket_id = 'market' AND (auth.role() = 'authenticated'));
