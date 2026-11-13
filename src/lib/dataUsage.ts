/**
 * Settings › Qualidade dos conteúdos. The phone remembers the three switches so they
 * apply at once. The account is the source of truth once a session starts
 * (accountContentQuality.ts): another phone receives them at sign-in.
 *
 * The only stored value that counts on this phone is the exact string "true".
 * Every read and write tolerates a storage that is missing or refuses.
 */

const SAVER_KEY = 'himmih-data-saver';
const AUTO_KEY = 'himmih-data-auto';
const HIGH_UPLOAD_KEY = 'himmih-upload-high';
const HDR_OFF_KEY = 'himmih-hdr-off';
/** This visit only. The exact stored word is the only dismissal that counts. */
const OFFER_KEY = 'himmih-data-saver-offer';
const OFFER_DISMISSED = 'dismissed';
/**
 * 4G reported under this downlink (Mbps), or with a long round trip and no fast downlink,
 * is treated as a slow link. Unknown, zero, and non-finite numbers are not slow.
 */
const SLOW_4G_DOWNLINK_MBPS = 0.7;
const SLOW_4G_RTT_MS = 1400;
const listeners = new Set<() => void>();
let offerDismissedMemory = false;

export interface NetworkSnapshot {
  saveData?: boolean;
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
}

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
  applyDataSaverHold(dataSaverOn());
  for (const listener of listeners) listener();
}

function applyDataSaverHold(on: boolean): void {
  if (typeof document === 'undefined') return;
  if (on) document.documentElement.dataset.saver = 'on';
  else delete document.documentElement.dataset.saver;
}

/** Puts the current data-saver choice on <html> when the platform starts. */
export function applyStoredDataSaver(): void {
  applyDataSaverHold(dataSaverOn());
}

/** The member's own "use less mobile data" switch. It applies when automatic management is off. */
export function dataSaverChosen(): boolean {
  return readFlag(SAVER_KEY);
}

/**
 * Automatic data management. On unless this phone stored the exact word "false".
 * Anything else, including a missing key, leaves it on.
 */
export function autoDataManage(): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setAutoDataManage(on: boolean): void {
  try {
    if (on === true) localStorage.removeItem(AUTO_KEY);
    else localStorage.setItem(AUTO_KEY, 'false');
  } catch {
    /* no storage: this page still follows the choice below */
  }
  applyDataSaverHold(dataSaverOn());
  for (const listener of listeners) listener();
}

type SaveDataConnection = NetworkSnapshot & {
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
};

function connection(): SaveDataConnection | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as { connection?: SaveDataConnection }).connection;
}

/**
 * A copy of the hints this page may trust. The live connection object is not kept, and a
 * type longer than the names the platform compares is dropped, so it can never be drawn.
 */
export function readNetworkSnapshot(): NetworkSnapshot {
  const net = connection();
  if (!net) return {};
  const type = net.effectiveType;
  const down = net.downlink;
  const rtt = net.rtt;
  return {
    saveData: net.saveData === true,
    effectiveType: typeof type === 'string' && type.length <= 16 ? type : undefined,
    downlink: typeof down === 'number' && Number.isFinite(down) ? down : undefined,
    rtt: typeof rtt === 'number' && Number.isFinite(rtt) ? rtt : undefined,
  };
}

/** 2G, 3G, or a 4G link that is actually slow. An unknown connection is not slow. */
export function slowLink(net: NetworkSnapshot | undefined): boolean {
  if (!net) return false;
  if (net.saveData === true) return true;
  const type = net.effectiveType;
  if (type === 'slow-2g' || type === '2g' || type === '3g') return true;
  if (type !== '4g') return false;
  const down = net.downlink;
  if (typeof down === 'number' && Number.isFinite(down) && down > 0 && down < SLOW_4G_DOWNLINK_MBPS) return true;
  const downlinkFast = typeof down === 'number' && Number.isFinite(down) && down >= 1.5;
  const rtt = net.rtt;
  return typeof rtt === 'number' && Number.isFinite(rtt) && rtt >= SLOW_4G_RTT_MS && !downlinkFast;
}

/** The browser's own Save-Data hint. Only a real boolean `true` counts. */
export function systemSaveData(): boolean {
  return connection()?.saveData === true;
}

/**
 * Whether videos wait for a tap.
 * Automatic management (the default) follows the link: slow means lighter, fast means normal.
 * With it off, only the member's switch or the browser's Save-Data hint turns it on.
 * Covers stay available either way, so a video can be recognised before it is opened.
 */
export function dataSaverOn(): boolean {
  if (autoDataManage()) return slowLink(readNetworkSnapshot());
  return dataSaverChosen() || systemSaveData();
}

/** 2G, 3G, a slow 4G, or the browser's own Save-Data hint. A fast or unknown connection is not metered. */
export function meteredNetwork(): boolean {
  return slowLink(readNetworkSnapshot());
}

/** Whether the slow-network suggestion should be on screen. Automatic management already handles a slow link. */
export function shouldOfferDataSaver(net: NetworkSnapshot | undefined, saverOn: boolean, dismissed: boolean, autoOn = true): boolean {
  if (autoOn || saverOn || dismissed) return false;
  if (net?.saveData === true) return false;
  return slowLink({ ...net, saveData: false });
}

export function dataSaverOfferDismissed(): boolean {
  if (offerDismissedMemory) return true;
  try {
    return sessionStorage.getItem(OFFER_KEY) === OFFER_DISMISSED;
  } catch {
    return false;
  }
}

/** Hides the suggestion for this visit. Stores one fixed word, never anything the page was given. */
export function dismissDataSaverOffer(): void {
  offerDismissedMemory = true;
  try {
    sessionStorage.setItem(OFFER_KEY, OFFER_DISMISSED);
  } catch {
    /* the memory flag still hides it */
  }
  for (const listener of listeners) listener();
}

export function resetDataSaverOfferForTests(): void {
  offerDismissedMemory = false;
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
  const onChange = () => {
    applyDataSaverHold(dataSaverOn());
    listener();
  };
  net?.addEventListener?.('change', onChange);
  return () => {
    listeners.delete(listener);
    net?.removeEventListener?.('change', onChange);
  };
}
