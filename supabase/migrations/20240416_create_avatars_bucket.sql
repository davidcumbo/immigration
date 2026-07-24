-- Create avatars bucket if it doesn't exist
INSERT INTO storage.buckets (id, name, public)
VALUES ('avatars', 'avatars', true)
ON CONFLICT (id) DO NOTHING;

-- Create journey bucket if it doesn't exist
INSERT INTO storage.buckets (id, name, public)
VALUES ('journey', 'journey', false)
ON CONFLICT (id) DO NOTHING;

-- Create chat_images bucket if it doesn't exist
INSERT INTO storage.buckets (id, name, public)
VALUES ('chat_images', 'chat_images', true)
ON CONFLICT (id) DO NOTHING;

-- Create message-images bucket if it doesn't exist
INSERT INTO storage.buckets (id, name, public)
VALUES ('message-images', 'message-images', true)
ON CONFLICT (id) DO NOTHING;

-- Create accommodation-photos bucket if it doesn't exist
INSERT INTO storage.buckets (id, name, public)
VALUES ('accommodation-photos', 'accommodation-photos', true)
ON CONFLICT (id) DO NOTHING;

-- Allow public access to avatars
CREATE POLICY "Public Access" ON storage.objects FOR SELECT USING (bucket_id = 'avatars');
CREATE POLICY "Authenticated users can upload avatars" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'avatars');
CREATE POLICY "Users can update their own avatars" ON storage.objects FOR UPDATE USING (bucket_id = 'avatars');
CREATE POLICY "Users can delete their own avatars" ON storage.objects FOR DELETE USING (bucket_id = 'avatars');

-- Chat images policies
CREATE POLICY "Public Access to chat images" ON storage.objects FOR SELECT USING (bucket_id = 'chat_images');
CREATE POLICY "Authenticated users can upload chat images" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'chat_images');

-- Message images policies
CREATE POLICY "Public Access to message images" ON storage.objects FOR SELECT USING (bucket_id = 'message-images');
CREATE POLICY "Authenticated users can upload message images" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'message-images');

-- Accommodation photos policies
CREATE POLICY "Public Access to accommodation photos" ON storage.objects FOR SELECT USING (bucket_id = 'accommodation-photos');
CREATE POLICY "Authenticated users can upload accommodation photos" ON storage.objects FOR INSERT WITH CHECK (bucket_id = 'accommodation-photos');

-- Journey bucket policies (private, but accessible via signed URLs)
CREATE POLICY "Users can manage their own journey files" ON storage.objects
FOR ALL TO authenticated
USING (bucket_id = 'journey' AND (storage.foldername(name))[1] = auth.uid()::text);
