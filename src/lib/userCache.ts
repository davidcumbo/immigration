/**
 * Persistent per-user data cache (localStorage, TTL'd).
 *
 * Security model — this file exists because caching user data in the browser is
 * only safe under three rules, all enforced here:
 *   1. Every key is namespaced by the OWNING user id. User B on the same machine
 *      can never read user A's cached rows back into the UI, because B's session
 *      derives different keys.
 *   2. purgeAllUserData() wipes every cached entry (ours AND the legacy
 *      un-namespaced keys) — AuthContext calls it on sign-out and on user switch,
 *      so nothing personal outlives the session on a shared computer.
 *   3. Reads validate shape and TTL; anything malformed is discarded, so a
 *      tampered localStorage entry degrades to a cache miss, never to trusted data.
 *
 * This caches DISPLAY data only. Never put tokens or secrets in here — the
 * Supabase session already has its own storage and its own lifecycle.
 */

import { indexedDbPersister } from './queryClient';
import { purgePublishOutbox } from './publishQueue/outbox';
import { resetPublishJobs } from './publishQueue/store';

const PREFIX = 'imm_cache';
const DEFAULT_TTL = 30 * 60 * 1000; // 30 minutes

interface Entry<T> {
  v: T;
  exp: number; // absolute expiry, epoch ms
}

const keyFor = (userId: string, name: string) => `${PREFIX}:${userId}:${name}`;

export function cacheGet<T>(userId: string | null | undefined, name: string): T | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(keyFor(userId, name));
    if (!raw) return null;
    const entry = JSON.parse(raw) as Entry<T>;
    if (!entry || typeof entry.exp !== 'number' || !('v' in entry)) {
      localStorage.removeItem(keyFor(userId, name));
      return null;
    }
    if (Date.now() > entry.exp) {
      localStorage.removeItem(keyFor(userId, name));
      return null;
    }
    return entry.v;
  } catch {
    return null;
  }
}

export function cacheSet<T>(userId: string | null | undefined, name: string, value: T, ttlMs = DEFAULT_TTL): void {
  if (!userId) return;
  try {
    const entry: Entry<T> = { v: value, exp: Date.now() + ttlMs };
    localStorage.setItem(keyFor(userId, name), JSON.stringify(entry));
  } catch {
    // Quota exceeded: drop our own oldest entries and retry once, then give up.
    try {
      purgeCacheEntries();
      localStorage.setItem(keyFor(userId, name), JSON.stringify({ v: value, exp: Date.now() + ttlMs }));
    } catch { /* cache is best-effort */ }
  }
}

export function cacheRemove(userId: string | null | undefined, name: string): void {
  if (!userId) return;
  try { localStorage.removeItem(keyFor(userId, name)); } catch { /* ignore */ }
}

/** Remove every imm_cache:* entry (all users). */
export function purgeCacheEntries(): void {
  try {
    const doomed: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(`${PREFIX}:`)) doomed.push(k);
    }
    doomed.forEach((k) => localStorage.removeItem(k));
  } catch { /* ignore */ }
}

/**
 * Full personal-data purge for sign-out / account switch.
 * Covers this utility's entries, the React Query persister snapshot (both the
 * current IndexedDB store and the pre-Phase-6 localStorage key it replaced),
 * and the legacy un-namespaced keys older features wrote personal data under.
 *
 * Async because the IndexedDB removal is — but the SAME immediate,
 * direct-removal shape as everything else in this function, not a reliance
 * on `queryClient.clear()`'s own throttled write-through eventually emptying
 * the persisted snapshot. Callers that can await it should (signOut already
 * is); the onAuthStateChange handler in AuthContext.tsx cannot (Supabase's
 * callback is synchronous) and fires it without awaiting instead — the
 * in-memory `queryClient.clear()` that runs alongside it already blanks what
 * renders immediately, and this finishes moments later.
 */
/**
 * Secrets the app once kept in the browser and no longer reads.
 *
 * A Gemini API key the user pasted into their profile used to be stored here, un-namespaced,
 * with no way to remove it — and nothing uses it any more (AI calls go through the Worker).
 * It outlived sign-out, so the next account on a shared device could read someone else's key.
 * Forgotten at startup as well as at sign-out: nothing needs it to survive even one load.
 */
const RETIRED_SECRET_KEYS = ['GEMINI_API_KEY'];

export function forgetRetiredSecrets(): void {
  RETIRED_SECRET_KEYS.forEach((k) => {
    try { localStorage.removeItem(k); } catch { /* ignore */ }
  });
}

export async function purgeAllUserData(): Promise<void> {
  purgeCacheEntries();
  forgetRetiredSecrets();
  const legacyKeys = [
    'EDX_PLATFORM_CACHE',        // Pre-Phase-6 React Query persister snapshot (localStorage)
    'edx_feed_cache',
    'panfilo_chat_messages',
    'panfilo_chat_mode',
    'panfilo_chat_role',
    'panfilo_interview_content',
    'panfilo_situation_analysis',
    'diaspora_relationship_chats',
    'diaspora_relationship_likes',
    'diaspora_relationship_matches',
    'diaspora_relationship_profile',
  ];
  legacyKeys.forEach((k) => {
    try { localStorage.removeItem(k); } catch { /* ignore */ }
  });
  try {
    await indexedDbPersister.removeClient();
  } catch { /* indexedDbStorage.ts already fails open; this is belt-and-braces */ }
  // Shorts and stories still being published belong to the account that is leaving: stop
  // them, and take their videos, pictures and drafts off the device (publishQueue/outbox.ts
  // fails open too).
  resetPublishJobs();
  await purgePublishOutbox();
}
