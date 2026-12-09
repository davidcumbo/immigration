/**
 * Per-device memory of which audio THIS member chose to download.
 *
 * Voice posts, audio comments and chat voice notes must not auto-fetch the
 * full object until the viewer taps. That choice stays on this device only.
 */

const STORAGE_KEY = 'imsg-audio-downloaded-v1';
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
    const trimmed = list.length > MAX_ENTRIES ? list.slice(list.length - MAX_ENTRIES) : list;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Quota / private mode — download still works for this session via React state.
  }
}

/** Stable id for an audio URL (path only — ignores host / query). */
export function audioMediaDownloadId(url: string): string {
  try {
    if (url.startsWith('/')) return url.split('?')[0] || url;
    if (url.startsWith('blob:') || url.startsWith('data:')) return url;
    const parsed = new URL(url);
    return parsed.pathname || url;
  } catch {
    return url;
  }
}

export function hasAudioMediaDownloaded(url: string): boolean {
  return readSet().has(audioMediaDownloadId(url));
}

export function markAudioMediaDownloaded(url: string): void {
  const set = readSet();
  const id = audioMediaDownloadId(url);
  if (set.has(id)) return;
  set.add(id);
  writeSet(set);
}

/** Local preview / in-hand recording — never gate behind download. */
export function isLocalAudioSrc(url: string): boolean {
  return url.startsWith('blob:') || url.startsWith('data:');
}
