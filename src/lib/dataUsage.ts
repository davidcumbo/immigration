/**
 * Settings › Qualidade dos conteúdos. The phone remembers the three switches so they
 * apply at once. The account is the source of truth once a session starts
 * (accountContentQuality.ts): another phone receives them at sign-in.
 *
 * The only stored value that counts on this phone is the exact string "true".
 * Every read and write tolerates a storage that is missing or refuses.
 */

const SAVER_KEY = 'himmih-data-saver';
const HIGH_UPLOAD_KEY = 'himmih-upload-high';
const HDR_OFF_KEY = 'himmih-hdr-off';
const listeners = new Set<() => void>();

function readFlag(key: string): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

function writeFlag(key: string, on: boolean): void {
  try {
    if (on === true) localStorage.setItem(key, 'true');
    else localStorage.removeItem(key);
  } catch {
    /* no storage: the choice still applies to this page */
  }
  for (const listener of listeners) listener();
}

/** The member's own "use less mobile data" switch. */
export function dataSaverChosen(): boolean {
  return readFlag(SAVER_KEY);
}

type SaveDataConnection = {
  saveData?: boolean;
  effectiveType?: string;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
};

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

/** 2G/3G, or the browser's own Save-Data hint. A fast or unknown connection is not metered. */
export function meteredNetwork(): boolean {
  if (systemSaveData()) return true;
  const type = connection()?.effectiveType;
  return type === 'slow-2g' || type === '2g' || type === '3g';
}

export function setDataSaver(on: boolean): void {
  writeFlag(SAVER_KEY, on);
}

/** Upload photos and video at the higher target, even on a slow network. Off by default. */
export function uploadHighQuality(): boolean {
  return readFlag(HIGH_UPLOAD_KEY);
}

export function setUploadHighQuality(on: boolean): void {
  writeFlag(HIGH_UPLOAD_KEY, on);
}

/**
 * Short side cap for a video upload when the member did not ask for the higher quality
 * and the network is metered. Undefined means the normal delivery target.
 */
export function uploadVideoShortSideCap(): number | undefined {
  if (uploadHighQuality() || !meteredNetwork()) return undefined;
  return 540;
}

/** The member asked to show HDR media at a normal brightness. */
export function hdrPresentationOff(): boolean {
  return readFlag(HDR_OFF_KEY);
}

function applyHdr(off: boolean): void {
  if (typeof document === 'undefined') return;
  if (off) document.documentElement.dataset.hdr = 'off';
  else delete document.documentElement.dataset.hdr;
}

/** Puts the remembered HDR choice on <html> — once, when the platform starts. */
export function applyStoredHdrLimit(): void {
  applyHdr(hdrPresentationOff());
}

export function setHdrPresentationOff(on: boolean): void {
  writeFlag(HDR_OFF_KEY, on);
  applyHdr(on === true);
}

/** Told when a switch changes, or when the browser's Save-Data hint changes. */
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
