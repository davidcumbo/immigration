import { supabase } from './supabase';

export interface UploadResult {
  url: string;
  key: string;
}

export interface UploadOptions {
  filename?: string;
  // When true, the object is stored privately and `url` is a short-lived signed URL.
  // Use for sensitive files (e.g. immigration documents). Store `key` in the DB and
  // call getSignedUrl(key) to mint a fresh link when displaying/downloading.
  private?: boolean;
}

// Uploads a file to Cloudflare R2 via the Worker's authenticated /api/upload endpoint.
// Public uploads return a stable /media URL; private uploads return a signed URL + key.
// Replaces supabase.storage.from(bucket).upload()+getPublicUrl().
export async function uploadToR2(
  bucket: string,
  file: File | Blob,
  options: UploadOptions = {}
): Promise<UploadResult> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('You must be signed in to upload files.');

  const form = new FormData();
  const name = options.filename || (file as File).name || 'upload';
  form.append('file', file, name);
  form.append('bucket', bucket);
  if (options.private) form.append('visibility', 'private');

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

// Mints a fresh short-lived signed URL for a private object key the current user owns.
export async function getSignedUrl(key: string): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('You must be signed in.');
  const res = await fetch('/api/sign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ key }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Could not sign URL.');
  }
  const { url } = (await res.json()) as { url: string };
  return url;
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
