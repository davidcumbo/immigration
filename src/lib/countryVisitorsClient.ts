/**
 * Country Turismo visitors — Worker only (no direct Postgres).
 */

import { freshAccessToken } from './freshAccessToken';
import { platformUrl } from './platform';
import { safeHref } from './safeUrl';
import { normalizeUserText } from './textSecurity';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO2 = /^[A-Za-z]{2}$/;

export const COUNTRY_VISITORS_LIMIT = 48;

export interface CountryVisitor {
  id: string;
  fullName: string;
  username: string;
  avatarUrl: string | null;
  placeName: string;
  visitedAt: string;
}

export function normalizeCountryVisitors(payload: unknown): { visitors: CountryVisitor[]; total: number } {
  const body = payload && typeof payload === 'object' ? payload as { items?: unknown; total?: unknown } : null;
  const list = Array.isArray(body?.items) ? body!.items : [];
  const visitors: CountryVisitor[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.id !== 'string' || !UUID.test(row.id) || seen.has(row.id)) continue;
    const placeName = normalizeUserText(
      typeof row.place_name === 'string' ? row.place_name : '',
      200,
    ).trim();
    if (!placeName) continue;
    const visitedAt = typeof row.visited_at === 'string' ? row.visited_at : '';
    if (!visitedAt) continue;
    const avatarRaw = row.avatar_url;
    const avatarUrl = typeof avatarRaw === 'string'
      ? (safeHref(avatarRaw, { allowRelative: true }) ?? null)
      : null;
    seen.add(row.id);
    visitors.push({
      id: row.id.toLowerCase(),
      fullName: normalizeUserText(typeof row.full_name === 'string' ? row.full_name : '', 120).trim(),
      username: normalizeUserText(typeof row.username === 'string' ? row.username : '', 64).trim(),
      avatarUrl,
      placeName,
      visitedAt,
    });
  }
  const totalRaw = Number(body?.total);
  const total = Number.isFinite(totalRaw) ? Math.max(visitors.length, Math.floor(totalRaw)) : visitors.length;
  return { visitors, total };
}

/** Soft-empty on any refusal — the country page must still open. */
export async function fetchCountryVisitors(code: string): Promise<{ visitors: CountryVisitor[]; total: number }> {
  const trimmed = code.trim();
  if (!ISO2.test(trimmed)) return { visitors: [], total: 0 };
  try {
    const token = await freshAccessToken();
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetch(
      platformUrl(`/api/country/visitors?code=${encodeURIComponent(trimmed.toUpperCase())}&limit=${COUNTRY_VISITORS_LIMIT}`),
      { headers },
    );
    if (!response.ok) return { visitors: [], total: 0 };
    return normalizeCountryVisitors(await response.json());
  } catch {
    return { visitors: [], total: 0 };
  }
}
