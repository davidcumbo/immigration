-- Storage buckets: size and type limits enforced by Supabase Storage itself.
--
-- These two buckets are the only uploads that do not pass through the Worker, so the
-- Worker's image profile (worker/imageProfile.ts) cannot protect them. The bucket's own
-- limits are the server-side control here, and before this migration:
--
--   compliance-photos  had NO size limit and NO type restriction at all. The only thing
--                      keeping an authenticated account from parking arbitrary files of any
--                      size under its own prefix was the browser code that happens to send
--                      a small JPEG.
--   news               allowed 8 MB per cover image, sized for an uncompressed upload.
--
-- The app now compresses every image before sending it (src/lib/imageCompression.ts): a
-- compliance capture is a ~1280px JPEG of a few hundred KB and a news cover is ~1600px and
-- under 1 MB, so the limits below leave real headroom while closing the gap.
--
-- Idempotent: plain UPDATEs keyed on the bucket id.

update storage.buckets
   set file_size_limit = 3 * 1024 * 1024,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
 where id = 'compliance-photos';

update storage.buckets
   set file_size_limit = 4 * 1024 * 1024,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']
 where id = 'news';
