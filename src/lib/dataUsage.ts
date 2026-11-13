/**
 * Data saver, the member's own switch (Settings › Uso de dados), next to the one the
 * browser reports as `Save-Data`. Either one stops in-feed video from starting on its own.
 *
 * Kept on this device only (localStorage): it is a property of the connection the person
 * is on, not of the account. Nothing is written to the profile, and the only stored
 * value that counts is the exact string "true". Every read and write tolerates a storage
 * that is missing or refuses (a private window, a WebView with site data cleared).
 */

const STORAGE_KEY = 'himmih-data-saver';
const listeners = new Set<() => void>();

/** The member's own switch, as this device remembers it. */
export function dataSaverChosen(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

type SaveDataConnection = { saveData?: boolean; addEventListener?: (type: string, listener: () => void) => void; removeEventListener?: (type: string, listener: () => void) => void };

function connection(): SaveDataConnection | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as { connection?: SaveDataConnection }).connection;
}

/** The browser's own Save-Data hint. Only a real boolean `true` counts. */
export function systemSaveData(): boolean {
  return connection()?.saveData === true;
}

/** Whether videos should wait for a tap: the member's switch or the browser's hint. */
export function dataSaverOn(): boolean {
  return dataSaverChosen() || systemSaveData();
}

export function setDataSaver(on: boolean): void {
  try {
    if (on === true) localStorage.setItem(STORAGE_KEY, 'true');
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* no storage: the choice still applies to this page */
  }
  for (const listener of listeners) listener();
}

/** Told when the member's switch changes, or when the browser's Save-Data hint changes. */
export function subscribeDataUsage(listener: () => void): () => void {
  listeners.add(listener);
  const net = connection();
  const onChange = () => listener();
  net?.addEventListener?.('change', onChange);
  return () => {
    listeners.delete(listener);
    net?.removeEventListener?.('change', onChange);
  };
}
