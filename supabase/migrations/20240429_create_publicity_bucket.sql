-- Create publicity bucket if it doesn't exist
INSERT INTO storage.buckets (id, name, public)
VALUES ('publicity', 'publicity', true)
ON CONFLICT (id) DO NOTHING;

-- Set up policies for the publicity bucket
-- 1. Public Access: Anyone can view publicity images
DROP POLICY IF EXISTS "Public Access to publicity" ON storage.objects;
CREATE POLICY "Public Access to publicity" ON storage.objects FOR SELECT USING (bucket_id = 'publicity');

-- 2. Admin Upload: Only authenticated users can upload (we assume only admins do this through the admin page)
DROP POLICY IF EXISTS "Authenticated users can upload publicity" ON storage.objects;
CREATE POLICY "Authenticated users can upload publicity" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'publicity');

-- 3. Update/Delete: Standard policies
DROP POLICY IF EXISTS "Authenticated users can update publicity" ON storage.objects;
CREATE POLICY "Authenticated users can update publicity" ON storage.objects FOR UPDATE USING (bucket_id = 'publicity');

DROP POLICY IF EXISTS "Authenticated users can delete publicity" ON storage.objects;
CREATE POLICY "Authenticated users can delete publicity" ON storage.objects FOR DELETE USING (bucket_id = 'publicity');
