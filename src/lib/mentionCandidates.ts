/**
 * One cheap load of @mention candidates: accompany-graph neighbours
 * (people you accompany + people who accompany you). Cached 10 minutes.
 * Handles are derived so email / empty / spaced usernames still work in @tokens.
 */

import { fetchAccompanying, fetchCompanions } from './recommendations/accompany';
import {
  MENTION_CANDIDATE_FETCH,
  mentionHandle,
  uniquifyMentionHandles,
  type MentionCandidate,
} from './commentMentions';

const TTL_MS = 10 * 60 * 1000;

type CacheEntry = { at: number; rows: MentionCandidate[] };

const cacheByViewer = new Map<string, CacheEntry>();

export function clearMentionCandidateCache(viewerId?: string): void {
  if (viewerId) cacheByViewer.delete(viewerId);
  else cacheByViewer.clear();
}

export async function loadMentionCandidates(viewerId: string): Promise<MentionCandidate[]> {
  if (!viewerId) return [];
  const hit = cacheByViewer.get(viewerId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.rows;

  const [outgoing, incoming] = await Promise.all([
    fetchAccompanying(viewerId, MENTION_CANDIDATE_FETCH, 0),
    fetchCompanions(viewerId, MENTION_CANDIDATE_FETCH, 0),
  ]);

  const byId = new Map<string, MentionCandidate>();
  for (const row of [...outgoing, ...incoming]) {
    if (!row?.id || row.id === viewerId || byId.has(row.id)) continue;
    const handle = mentionHandle({
      id: row.id,
      username: row.username,
      fullName: row.fullName,
    });
    if (!handle) continue;
    byId.set(row.id, {
      id: row.id,
      username: handle,
      fullName: (row.fullName || handle).trim(),
      avatarUrl: row.avatarUrl || '',
    });
  }

  const candidates = uniquifyMentionHandles([...byId.values()]);
  cacheByViewer.set(viewerId, { at: Date.now(), rows: candidates });
  return candidates;
}

export function mentionCandidateMap(candidates: MentionCandidate[]): Map<string, MentionCandidate> {
  const map = new Map<string, MentionCandidate>();
  for (const c of candidates) map.set(c.username.toLowerCase(), c);
  return map;
}
