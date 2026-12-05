/**
 * Profile header Visitas social-proof faces — Worker only, keyed by country set.
 */

import { freshAccessToken } from './freshAccessToken';
import { platformUrl } from './platform';
import { safeHref } from './safeUrl';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO2 = /^[A-Za-z]{2}$/;

export interface ProfileVisitSummary {
  count: number;
  /** Sorted unique ISO country codes joined by `,` — changes only when a new country is visited. */
  countryKey: string;
}

export interface ProfileVisitProofFace {
  countryCode: string;
  userId: string;
  avatarUrl: string;
}

export function normalizeVisitSummary(body: unknown): ProfileVisitSummary {
  const row = body && typeof body === 'object' ? body as Record<string, unknown> : null;
  const countRaw = Number(row?.count);
  const count = Number.isFinite(countRaw) ? Math.max(0, Math.floor(countRaw)) : 0;
  const countryKey = typeof row?.country_key === 'string' ? row.country_key.trim() : '';
  return { count, countryKey };
}

export function normalizeVisitProofFaces(body: unknown): ProfileVisitProofFace[] {
  const row = body && typeof body === 'object' ? body as { faces?: unknown } : null;
  const list = Array.isArray(row?.faces) ? row!.faces : [];
  const out: ProfileVisitProofFace[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const face = entry as Record<string, unknown>;
    const codeRaw = typeof face.country_code === 'string' ? face.country_code.trim() : '';
    if (!ISO2.test(codeRaw)) continue;
    const countryCode = codeRaw.toUpperCase();
    if (seen.has(countryCode)) continue;
    if (typeof face.user_id !== 'string' || !UUID.test(face.user_id)) continue;
    const avatarUrl = typeof face.avatar_url === 'string'
      ? (safeHref(face.avatar_url, { allowRelative: true }) ?? null)
      : null;
    if (!avatarUrl) continue;
    seen.add(countryCode);
    out.push({
      countryCode,
      userId: face.user_id.toLowerCase(),
      avatarUrl,
    });
    if (out.length >= 12) break;
  }
  return out;
}

export async function fetchProfileVisitSummary(userId: string): Promise<ProfileVisitSummary> {
  try {
    const token = await freshAccessToken();
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(
      platformUrl(`/api/profile/visits/count?id=${encodeURIComponent(userId)}`),
      { headers },
    );
    if (!response.ok) return { count: 0, countryKey: '' };
    return normalizeVisitSummary(await response.json());
  } catch {
    return { count: 0, countryKey: '' };
  }
}

export async function fetchProfileVisitProof(userId: string): Promise<ProfileVisitProofFace[]> {
  try {
    const token = await freshAccessToken();
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(
      platformUrl(`/api/profile/visits/proof?id=${encodeURIComponent(userId)}&limit=8`),
      { headers },
    );
    if (!response.ok) return [];
    return normalizeVisitProofFaces(await response.json());
  } catch {
    return [];
  }
}
