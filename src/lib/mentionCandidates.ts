/**
 * One cheap load of @mention candidates: people the viewer accompanies.
 * Cached in-module for 10 minutes so opening the comment sheet does not
 * re-hit list_accompanying on every keystroke or every Short.
 */

import { fetchAccompanying } from './recommendations/accompany';
import {
  MENTION_CANDIDATE_FETCH,
  type MentionCandidate,
  isMentionUsername,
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

  const rows = await fetchAccompanying(viewerId, MENTION_CANDIDATE_FETCH, 0);
  const candidates: MentionCandidate[] = [];
  for (const row of rows) {
    const username = (row.username || '').trim();
    if (!isMentionUsername(username)) continue;
    candidates.push({
      id: row.id,
      username,
      fullName: (row.fullName || username).trim(),
      avatarUrl: row.avatarUrl || '',
    });
  }
  cacheByViewer.set(viewerId, { at: Date.now(), rows: candidates });
  return candidates;
}

export function mentionCandidateMap(candidates: MentionCandidate[]): Map<string, MentionCandidate> {
  const map = new Map<string, MentionCandidate>();
  for (const c of candidates) map.set(c.username.toLowerCase(), c);
  return map;
}
