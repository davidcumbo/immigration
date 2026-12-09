/**
 * Per-device memory of which chat media THIS member chose to download.
 *
 * The full `/media/…` bytes are never requested until the viewer taps download.
 * That choice stays on this device only — other members in the same room keep
 * seeing the placeholder until they tap too. Caps the set so a long-lived phone
 * cannot grow an unbounded localStorage entry.
 */

const STORAGE_KEY = 'imsg-chat-media-downloaded-v1';
const MAX_ENTRIES = 800;

function readSet(): Set<string> {
  if (typeof localStorage === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return new Set();
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return new Set();
    return new Set(list.filter((item): item is string => typeof item === 'string' && item.length > 0));
  } catch {
    return new Set();
  }
}

function writeSet(set: Set<string>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const list = [...set];
    // Drop oldest when over the cap (Set insertion order is preserved).
    const trimmed = list.length > MAX_ENTRIES ? list.slice(list.length - MAX_ENTRIES) : list;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Quota / private mode — download still works for this session via React state.
  }
}

/** Stable id for a chat media URL (path only — ignores host / query). */
export function chatMediaDownloadId(url: string): string {
  try {
    if (url.startsWith('/')) return url.split('?')[0] || url;
    const parsed = new URL(url);
    return parsed.pathname || url;
  } catch {
    return url;
  }
}

export function hasChatMediaDownloaded(url: string): boolean {
  return readSet().has(chatMediaDownloadId(url));
}

export function markChatMediaDownloaded(url: string): void {
  const set = readSet();
  const id = chatMediaDownloadId(url);
  if (set.has(id)) return;
  set.add(id);
  writeSet(set);
}

/**
 * Tiny LQIP sibling the Worker stores next to chat / group photos:
 *   /media/chat_images/u/uuid.jpg  → /media/chat_images/u/uuid.lqip.webp
 * Older photos without a sibling 404; the UI then uses a solid placeholder.
 */
export function chatMediaLqipUrl(fullUrl: string): string | null {
  const id = chatMediaDownloadId(fullUrl);
  if (!id.startsWith('/media/chat_images/') && !id.startsWith('/media/group-images/')) {
    return null;
  }
  if (/\.lqip\./i.test(id)) return null;
  const replaced = id.replace(/(\.[a-z0-9]+)$/i, '.lqip.webp');
  return replaced === id ? null : replaced;
}
