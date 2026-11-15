/**
 * Pages the reader has opened on HIMMIH — used only for ad retargeting (engaged_page_ids).
 * Stored locally; never sent except as part of the reader's targeting signals on the client.
 */

const STORAGE_KEY = 'himmih-ads-engaged-pages';
const MAX_PAGES = 50;
const RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Entry { id: string; at: number }

function readEntries(): Entry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) as unknown : null;
    if (!Array.isArray(parsed)) return [];
    const now = Date.now();
    return parsed.flatMap((item) => {
      if (typeof item !== 'object' || item === null) return [];
      const id = typeof (item as Entry).id === 'string' ? (item as Entry).id : '';
      const at = typeof (item as Entry).at === 'number' ? (item as Entry).at : 0;
      if (!UUID_RE.test(id) || now - at > RETENTION_MS) return [];
      return [{ id, at }];
    });
  } catch {
    return [];
  }
}

function writeEntries(entries: Entry[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_PAGES)));
  } catch {
    /* storage blocked */
  }
}

/** Remember that this viewer opened a HIMMIH business or organization page. */
export function recordPageEngagement(pageId: string): void {
  if (!UUID_RE.test(pageId)) return;
  const now = Date.now();
  const next = [{ id: pageId, at: now }, ...readEntries().filter((e) => e.id !== pageId)];
  writeEntries(next);
}

/** Page ids still within the retention window — inputs to retargeting matching. */
export function readEngagedPageIds(): string[] {
  return readEntries().map((e) => e.id);
}