import { supabase } from './supabase';

export interface UploadResult {
  url: string;
  key: string;
}

// Uploads a file to Cloudflare R2 via the Worker's authenticated /api/upload endpoint.
// Returns the public URL (same-origin /media/<key>) to store in the database, plus the
// R2 key (useful for later deletion). Replaces supabase.storage.from(bucket).upload()+getPublicUrl().
export async function uploadToR2(
  bucket: string,
  file: File | Blob,
  filename?: string
): Promise<UploadResult> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('You must be signed in to upload files.');

  const form = new FormData();
  const name = filename || (file as File).name || 'upload';
  form.append('file', file, name);
  form.append('bucket', bucket);

  const res = await fetch('/api/upload', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Upload failed.');
  }
  return (await res.json()) as UploadResult;
}

// Deletes an object the current user owns (key must contain /<userId>/).
export async function deleteFromR2(key: string): Promise<void> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return;
  await fetch('/api/delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ key }),
  });
}
