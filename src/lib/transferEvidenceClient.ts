import { freshAccessToken } from './freshAccessToken';
import { platformUrl } from './platform';
import { recordTransferEvidence } from './transferEvidenceCapture';
import type { TransferEvidenceItem } from '../transferEvidence/EvidencePanel';

/**
 * immitrip.com's side of the bank-transfer evidence (worker/transferEvidence.ts, /api/transfer-evidence*): the member's
 * location and selfie before a plan (HP), a credit pack (HK) or "Pagar" (HT), and the staff view of it. Every call is a
 * Worker route with the session's token — none of it reads Postgres from the browser.
 */

async function authorized(): Promise<Record<string, string>> {
  const token = await freshAccessToken();
  if (!token) throw new Error('Invalid or expired session.');
  return { Authorization: `Bearer ${token}` };
}

/** Before an HP/HK/HT request: location and selfie, each when the member allows it. Resolves whatever happens. */
export function captureTransferEvidence(purpose: 'HP' | 'HK' | 'HT'): Promise<void> {
  return recordTransferEvidence(purpose, async (form) => {
    await fetch(platformUrl('/api/transfer-evidence'), {
      method: 'POST', headers: await authorized(), body: form, signal: AbortSignal.timeout(30_000),
    });
  });
}

async function answer<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({})) as { data?: T; error?: string };
  if (!response.ok) throw new Error(body.error || 'Request failed.');
  return body.data as T;
}

/** The evidence of the HP-/HK-/HT- references a staff queue shows (the database decides who may, and records it). */
export async function listTransferEvidence(references: string[]): Promise<TransferEvidenceItem[]> {
  const response = await fetch(platformUrl('/api/transfer-evidence/staff'), {
    method: 'POST',
    headers: { ...(await authorized()), 'Content-Type': 'application/json' },
    body: JSON.stringify({ references: references.slice(0, 200) }),
    signal: AbortSignal.timeout(20_000),
  });
  const items = await answer<TransferEvidenceItem[]>(response);
  return Array.isArray(items) ? items : [];
}

/** The admin's user page: the member's bank-transfer evidence, beside their compliance photos. */
export async function listMemberTransferEvidence(userId: string): Promise<TransferEvidenceItem[]> {
  const response = await fetch(platformUrl('/api/transfer-evidence/staff'), {
    method: 'POST',
    headers: { ...(await authorized()), 'Content-Type': 'application/json' },
    body: JSON.stringify({ user_id: userId }),
    signal: AbortSignal.timeout(20_000),
  });
  const items = await answer<TransferEvidenceItem[]>(response);
  return Array.isArray(items) ? items : [];
}

/** One selfie, fetched with the token and shown from memory (the caller revokes the object URL). */
export async function transferEvidencePhotoUrl(id: string): Promise<string> {
  const response = await fetch(platformUrl(`/api/transfer-evidence/photo?id=${encodeURIComponent(id)}`), {
    headers: await authorized(), cache: 'no-store', signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error('Request failed.');
  return URL.createObjectURL(await response.blob());
}

export async function deleteTransferEvidencePhoto(id: string): Promise<void> {
  const response = await fetch(platformUrl('/api/transfer-evidence/photo/delete'), {
    method: 'POST',
    headers: { ...(await authorized()), 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
    signal: AbortSignal.timeout(20_000),
  });
  await answer<unknown>(response);
}
