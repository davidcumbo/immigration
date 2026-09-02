-- Removes every Supabase Storage bucket except `news` (20260903150000) and `compliance-photos`
-- (20260726000002, still actively used by the forced-compliance photo flow — ComplianceGate.tsx
-- / AdminUserDetail.tsx — and holding 3 real evidence photos at the time of this migration).
--
-- Everything else here is legacy from before the platform's move to Cloudflare R2
-- (worker/index.ts `/api/upload`, see ALLOWED_UPLOAD_BUCKETS): confirmed empty
-- (`select bucket_id, count(*) from storage.objects group by bucket_id` returned only
-- compliance-photos) before this cleanup. Owner-requested, not a routine change.
--
-- The bucket rows themselves are already gone — `delete from storage.buckets` is rejected at
-- the database level (storage.protect_delete(): "Direct deletion from storage tables is not
-- allowed. Use the Storage API instead."), so the 13 buckets were removed via
-- `POST /storage/v1/bucket/{id}/empty` + `DELETE /storage/v1/bucket/{id}` against the Storage
-- API (service-role authenticated, key resolved transiently via the Management API and never
-- persisted), not through this migration.
--
-- What this migration DOES do: policies on storage.objects are matched by a
-- `bucket_id = '...'` condition, not FK-linked to the bucket row, so deleting a bucket does not
-- drop its policies on its own — every one of them is dropped explicitly below so no stale,
-- unreachable policy referencing a now-nonexistent bucket is left behind.

-- business_profile_images
drop policy if exists "Acesso Público" on storage.objects;
drop policy if exists "Usuários autenticados podem fazer upload" on storage.objects;
drop policy if exists "Usuários podem atualizar suas próprias imagens" on storage.objects;
drop policy if exists "Usuários podem excluir suas próprias imagens" on storage.objects;

-- journey
drop policy if exists "Admins Visualizam" on storage.objects;
drop policy if exists "Authenticated Upload Access" on storage.objects;
drop policy if exists "Dono Deleta" on storage.objects;
drop policy if exists "Dono Upload" on storage.objects;
drop policy if exists "Dono Visualiza" on storage.objects;
drop policy if exists "Owner Delete Access" on storage.objects;
drop policy if exists "Owner Select Access" on storage.objects;
drop policy if exists "Owner Update Access" on storage.objects;
drop policy if exists "Users can manage their own journey files" on storage.objects;
drop policy if exists "journey_delete_own_folder" on storage.objects;
drop policy if exists "journey_select_own_folder" on storage.objects;
drop policy if exists "journey_update_own_folder" on storage.objects;
drop policy if exists "journey_upload_own_folder" on storage.objects;

-- chat_images
drop policy if exists "Anyone can view chat images" on storage.objects;
drop policy if exists "Authenticated users can delete chat images" on storage.objects;
drop policy if exists "Authenticated users can update chat images" on storage.objects;
drop policy if exists "Authenticated users can upload chat images" on storage.objects;
drop policy if exists "Public Access to chat images" on storage.objects;

-- accommodation-photos
drop policy if exists "Authenticated Upload" on storage.objects;
drop policy if exists "Authenticated users can upload accommodation photos" on storage.objects;
drop policy if exists "Owner Delete" on storage.objects;
drop policy if exists "Public Access" on storage.objects;
drop policy if exists "Public Access to accommodation photos" on storage.objects;
drop policy if exists "accommodation_photos_authenticated_delete" on storage.objects;
drop policy if exists "accommodation_photos_authenticated_insert" on storage.objects;

-- publicity
drop policy if exists "Authenticated users can delete publicity" on storage.objects;
drop policy if exists "Authenticated users can update publicity" on storage.objects;
drop policy if exists "Authenticated users can upload publicity" on storage.objects;
drop policy if exists "Public Access to publicity" on storage.objects;

-- market
drop policy if exists "Authenticated users can upload market images" on storage.objects;
drop policy if exists "Public Access to market images" on storage.objects;
drop policy if exists "Users can delete market images" on storage.objects;

-- message-images
drop policy if exists "Authenticated users can upload message images" on storage.objects;
drop policy if exists "Public Access to message images" on storage.objects;
drop policy if exists "message_images_authenticated_upload" on storage.objects;

-- posts
drop policy if exists "Posts Public Access" on storage.objects;
drop policy if exists "Authenticated users can upload post images" on storage.objects;
drop policy if exists "Users can delete their own post images" on storage.objects;

-- avatars
drop policy if exists "Authenticated users can upload avatars" on storage.objects;
drop policy if exists "Users can delete their own avatars" on storage.objects;
drop policy if exists "Users can update their own avatars" on storage.objects;

-- audios
drop policy if exists "audios_authenticated_insert_no_folder_check_dbg" on storage.objects;
drop policy if exists "audios_authenticated_insert_own_folder" on storage.objects;
drop policy if exists "audios_public_authenticated_insert" on storage.objects;

-- publicity-screens
drop policy if exists "publicity_screens_delete_own_bucket" on storage.objects;
drop policy if exists "publicity_screens_insert_public_bucket" on storage.objects;

-- admin-reels, profile_photo: no policies were ever created for either (confirmed against
-- pg_policies before writing this migration) — nothing to drop.
