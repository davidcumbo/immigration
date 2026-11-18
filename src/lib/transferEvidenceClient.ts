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

/** Before an HP/HK/HT/HS request: location and selfie, each when the member allows it. Resolves whatever happens. */
export function captureTransferEvidence(purpose: 'HP' | 'HK' | 'HT' | 'HS'): Promise<void> {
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

/** The Business (plans, Panfilo.ai credits) and Ads (deposits) bank-transfer queues the staff console shows next to HIMMIH TRIP's. */
export interface ProductTransfers {
  business_plans: Array<{ id: string; reference: string; organization_name: string; plan_name: string; duration_months: number; amount_cents: number; currency: string; created_at: string }>;
  business_credits: Array<{ id: string; reference: string; organization_name: string; pack_name: string; credits: number; amount_cents: number; created_at: string }>;
  ads_deposits: Array<{ id: string; reference: string; account_name: string; requester_name: string | null; amount_cents: number; currency: string; created_at: string }>;
}

export async function listProductTransfers(): Promise<ProductTransfers> {
  const response = await fetch(platformUrl('/api/transfer-evidence/product-queues'), {
    method: 'POST',
    headers: { ...(await authorized()), 'Content-Type': 'application/json' },
    body: '{}',
    signal: AbortSignal.timeout(20_000),
  });
  const data = await answer<Partial<ProductTransfers>>(response);
  return { business_plans: data?.business_plans ?? [], business_credits: data?.business_credits ?? [], ads_deposits: data?.ads_deposits ?? [] };
}

/** Approve or refuse a Business request, or refuse an Ads deposit (a refusal always carries the reason the requester reads). */
export async function decideProductTransfer(input: { kind: 'business_plan' | 'business_credit' | 'ads_deposit'; id: string; approve: boolean; note?: string }): Promise<void> {
  const response = await fetch(platformUrl('/api/transfer-evidence/product-decide'), {
    method: 'POST',
    headers: { ...(await authorized()), 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(20_000),
  });
  await answer<unknown>(response);
}
