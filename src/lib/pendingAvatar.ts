/**
 * Signup avatar hand-off.
 *
 * With email confirmation ON, supabase.auth.signUp() returns no session, so the
 * avatar picked during registration cannot be uploaded yet — /api/upload needs a
 * JWT (see storage.ts). The File object dies with the page, and the user leaves
 * for their inbox long before a session exists.
 *
 * So the picked image is downscaled and parked here, then claimed by AuthContext
 * on the first authenticated load after the confirmation link is clicked.
 *
 * This entry is written with no session, so it cannot be namespaced by user id
 * the way userCache.ts entries are. Three guards stand in for that:
 *   1. it records the email it was picked for, and is only claimed by a session
 *      whose email matches — on a shared machine one person's avatar can never
 *      land on another person's profile;
 *   2. it expires, so an abandoned signup leaves nothing behind;
 *   3. it is removed the moment it is claimed, success or failure, so a broken
 *      upload degrades to "no avatar" (fixable in Settings) instead of retrying
 *      on every page load forever.
 *
 * Holds a self-chosen profile picture only. Nothing sensitive belongs in here.
 */

const KEY = 'imm_pending_avatar';

// Matches Supabase's default confirmation-link lifetime: once the link is dead
// the signup can never complete, so the image has nothing left to attach to.
const TTL = 24 * 60 * 60 * 1000;

// Avatars render at ~40-96px; 256 stays sharp on retina and keeps the base64
// payload near 20KB, well inside the localStorage quota.
const SIZE = 256;

interface PendingAvatar {
  email: string;
  dataUrl: string;
  exp: number;
}

/** Centre-crop to a square and re-encode small, so the original file size is irrelevant. */
async function downscale(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is unavailable.');

    const side = Math.min(bitmap.width, bitmap.height);
    ctx.drawImage(
      bitmap,
      (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side,
      0, 0, SIZE, SIZE
    );
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    bitmap.close();
  }
}

/** Decoded by hand rather than fetch(dataUrl) so the site's CSP has no say in it. */
function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const type = header.match(/:(.*?);/)?.[1] || 'image/jpeg';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type });
}

/**
 * Park the avatar chosen at signup until the account is confirmed.
 * Best-effort: a failure here must never block the registration itself.
 */
export async function savePendingAvatar(file: File, email: string): Promise<void> {
  try {
    const entry: PendingAvatar = {
      email: email.trim().toLowerCase(),
      dataUrl: await downscale(file),
      exp: Date.now() + TTL,
    };
    localStorage.setItem(KEY, JSON.stringify(entry));
  } catch (err) {
    console.warn('Could not store the signup avatar:', err);
  }
}

/**
 * Hand back the parked avatar if it belongs to this email, and forget it either way.
 * Returns null when there is nothing to claim, it expired, or it was someone else's.
 */
export function claimPendingAvatar(email: string | null | undefined): Blob | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;

    const entry = JSON.parse(raw) as PendingAvatar;
    const valid =
      entry &&
      typeof entry.dataUrl === 'string' &&
      typeof entry.email === 'string' &&
      typeof entry.exp === 'number';

    // Someone else's pending signup on this machine: leave it for its owner.
    if (valid && entry.email !== (email || '').trim().toLowerCase() && Date.now() <= entry.exp) {
      return null;
    }

    localStorage.removeItem(KEY);
    if (!valid || Date.now() > entry.exp) return null;

    return dataUrlToBlob(entry.dataUrl);
  } catch {
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
    return null;
  }
}
