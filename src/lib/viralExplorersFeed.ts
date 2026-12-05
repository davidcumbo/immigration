/**
 * Exploradores virais on the Home Feed — Worker only.
 */

import { freshAccessToken } from './freshAccessToken';
import { platformUrl } from './platform';
import { safeHref } from './safeUrl';
import { normalizeUserText } from './textSecurity';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO2 = /^[A-Za-z]{2}$/;

export const VIRAL_EXPLORERS_FEED_LIMIT = 8;

export interface ViralExplorer {
  id: string;
  fullName: string;
  username: string;
  avatarUrl: string | null;
  visitCount: number;
  countryCode: string | null;
  countryName: string;
}

export function normalizeViralExplorers(payload: unknown): ViralExplorer[] {
  const body = payload && typeof payload === 'object' ? payload as { items?: unknown } : null;
  const list = Array.isArray(body?.items) ? body!.items : [];
  const out: ViralExplorer[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.id !== 'string' || !UUID.test(row.id) || seen.has(row.id.toLowerCase())) continue;
    const visitRaw = Number(row.visit_count ?? row.visitCount);
    const visitCount = Number.isFinite(visitRaw) ? Math.max(0, Math.floor(visitRaw)) : 0;
    if (visitCount < 1) continue;
    const codeRaw = typeof (row.country_code ?? row.countryCode) === 'string'
      ? String(row.country_code ?? row.countryCode).trim()
      : '';
    const countryCode = ISO2.test(codeRaw) ? codeRaw.toUpperCase() : null;
    const avatarRaw = row.avatar_url ?? row.avatarUrl;
    const avatarUrl = typeof avatarRaw === 'string'
      ? (safeHref(avatarRaw, { allowRelative: true }) ?? null)
      : null;
    seen.add(row.id.toLowerCase());
    out.push({
      id: row.id.toLowerCase(),
      fullName: normalizeUserText(
        typeof (row.full_name ?? row.fullName) === 'string'
          ? String(row.full_name ?? row.fullName)
          : '',
        120,
      ).trim() || '—',
      username: normalizeUserText(
        typeof row.username === 'string' ? row.username : '',
        64,
      ).trim(),
      avatarUrl,
      visitCount,
      countryCode,
      countryName: normalizeUserText(
        typeof (row.country_name ?? row.countryName) === 'string'
          ? String(row.country_name ?? row.countryName)
          : '',
        120,
      ).trim(),
    });
  }
  return out;
}

export async function fetchViralExplorersFeed(
  viewerId: string | undefined,
  limit = VIRAL_EXPLORERS_FEED_LIMIT,
): Promise<ViralExplorer[]> {
  if (!viewerId) return [];
  try {
    const token = await freshAccessToken(viewerId);
    if (!token) return [];
    const response = await fetch(
      platformUrl(`/api/feed/viral-explorers?limit=${Math.max(1, Math.min(12, limit))}`),
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!response.ok) return [];
    return normalizeViralExplorers(await response.json());
  } catch {
    return [];
  }
}

const exposureKey = (viewerId: string) => `viral-explorers-feed-seen:${viewerId}`;

export function readViralExplorersFeedSeen(viewerId: string | undefined): number {
  if (!viewerId) return 0;
  try {
    const value = Number(sessionStorage.getItem(exposureKey(viewerId)));
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function markViralExplorersFeedSeen(viewerId: string): void {
  try {
    sessionStorage.setItem(exposureKey(viewerId), String(Date.now()));
  } catch {
    /* Storage is optional. */
  }
}
