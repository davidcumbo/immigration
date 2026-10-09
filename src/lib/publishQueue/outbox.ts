/**
 * Background publishing — the device's outbox.
 *
 * A phone suspends a page in the background and sometimes discards it outright. Without
 * this, a Short or a story being sent when that happens is simply gone. With it, what is
 * being published (the optimised video, the picture) and the details the creator wrote stay
 * on the device until the server has them, and the next time the app opens the job carries
 * on from where it stopped.
 *
 * Two object stores: `jobs` holds the small record that changes as the job moves (it is
 * rewritten several times), `media` holds the video or picture and its poster, written once.
 * Keeping them apart means a status change never makes the browser copy 100 MB again.
 *
 * Privacy: every record carries the account it belongs to and is only ever resumed for that
 * account (engine.ts); sign-out deletes the whole database (userCache.ts); anything older
 * than a day is dropped unread. Nothing secret is stored — the session token is read fresh
 * from Supabase at every request.
 *
 * FAILS OPEN, like indexedDbStorage.ts: a browser without IndexedDB, a private window, a full
 * disk — every call settles, and the job simply runs without surviving a reload.
 */

import type { PublishKind } from './store';

export interface ShortPublishDraft {
  pageId: string;
  pageName: string | null;
  caption: string | null;
  category: string | null;
  visibility: 'public' | 'followers';
  hashtags: string[];
  routePhrase: string;
}

/** What `create_poll` is called with, computed when the story was composed. */
export interface StoryPollParams {
  p_question: string;
  p_options: string[];
  p_allow_multiple: boolean;
  p_expires_at: string;
}

export interface StoryPublishDraft {
  /** A video story (resumable upload), or a picture: a photo, a Canvas or a poll, already painted. */
  type: 'video' | 'image' | 'poll';
  description: string;
  /** The picture's file name, so a reload can rebuild the file the uploader expects. */
  filename: string;
  /** The map pin. Asked once (`positionAsked`), then kept — null when refused or unavailable. */
  positionAsked: boolean;
  position: { latitude: number; longitude: number } | null;
  /** Picture stories: the story row's id, chosen here so a repeat can never post it twice. */
  rowId: string;
  /** Picture stories: where R2 put it, once it is there. */
  mediaUrl: string | null;
  /** Picture stories: the row exists. */
  inserted: boolean;
  poll: StoryPollParams | null;
  pollDone: boolean;
  /** Video stories: the poster (required) is on the server. */
  posterUploaded: boolean;
}

export interface OutboxRecord {
  id: string;
  userId: string;
  createdAt: number;
  kind: PublishKind;
  /** The server resumes the same session for the same key; a new key starts a new one. */
  idempotencyKey: string;
  /** Video jobs: the Short's or story's id, known once the server opened the session. */
  resourceId: string | null;
  /** The server's session, so a cancel can release what it holds. */
  uploadId: string | null;
  /** The request that finalises the upload went out: from here a new session could duplicate it. */
  completeSent: boolean;
  /** Whether the video or picture is in the `media` store. Before that the job cannot outlive the page. */
  hasMedia: boolean;
  /** A failure the creator has not dismissed yet: the server's own words, or an i18n key. */
  failure: string | null;
  failureKey: string | null;
  short: ShortPublishDraft | null;
  story: StoryPublishDraft | null;
}

export interface OutboxMedia {
  /** The optimised video, or the picture. */
  main: Blob;
  poster: Blob | null;
}

const DB_NAME = 'himmih-publish-outbox';
const DB_VERSION = 1;
const JOBS = 'jobs';
const MEDIA = 'media';
const FLAG_KEY = 'himmih:publish-outbox';
/** Records older than this are never resumed — the creator has long moved on. */
export const OUTBOX_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const META_TIMEOUT_MS = 3000;
/** Writing the video itself can take a while on a slow phone. */
const MEDIA_TIMEOUT_MS = 60_000;

/** Cheap check the app shell makes on every start: is there anything to open the database for? */
export function hasOutboxFlag(): boolean {
  try {
    return localStorage.getItem(FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

function setFlag(on: boolean): void {
  try {
    if (on) localStorage.setItem(FLAG_KEY, '1');
    else localStorage.removeItem(FLAG_KEY);
  } catch {
    // Without the flag the outbox is only looked at when a job is started in this tab.
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`publish outbox ${label} timed out`)), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

function openDb(): Promise<IDBDatabase> {
  return withTimeout(new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      if (typeof indexedDB === 'undefined' || !indexedDB) throw new Error('indexedDB unavailable');
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(JOBS)) db.createObjectStore(JOBS, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(MEDIA)) db.createObjectStore(MEDIA);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('indexedDB open failed'));
    request.onblocked = () => reject(new Error('indexedDB open blocked'));
  }), META_TIMEOUT_MS, 'open');
}

async function run<T>(
  stores: string[], mode: IDBTransactionMode, ms: number, label: string,
  body: (tx: IDBTransaction) => IDBRequest<T> | void,
): Promise<T | undefined> {
  const db = await openDb();
  try {
    return await withTimeout(new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(stores, mode);
      const request = body(tx);
      tx.oncomplete = () => resolve(request ? request.result : undefined);
      tx.onerror = () => reject(tx.error ?? new Error(`${label} failed`));
      tx.onabort = () => reject(tx.error ?? new Error(`${label} aborted`));
    }), ms, label);
  } finally {
    db.close();
  }
}

const warn = (operation: string, error: unknown) => {
  console.warn(`[publishOutbox] ${operation} failed, continuing without it:`, error);
};

export async function putOutboxRecord(record: OutboxRecord): Promise<boolean> {
  try {
    await run([JOBS], 'readwrite', META_TIMEOUT_MS, 'put', (tx) => tx.objectStore(JOBS).put(record));
    setFlag(true);
    return true;
  } catch (error) {
    warn('put', error);
    return false;
  }
}

export async function putOutboxMedia(id: string, media: OutboxMedia): Promise<boolean> {
  try {
    await run([MEDIA], 'readwrite', MEDIA_TIMEOUT_MS, 'put media', (tx) => tx.objectStore(MEDIA).put(media, id));
    return true;
  } catch (error) {
    // Quota exceeded, typically. The job carries on; it just cannot survive a reload.
    warn('put media', error);
    return false;
  }
}

export async function getOutboxMedia(id: string): Promise<OutboxMedia | null> {
  try {
    const media = await run<OutboxMedia>([MEDIA], 'readonly', MEDIA_TIMEOUT_MS, 'get media',
      (tx) => tx.objectStore(MEDIA).get(id) as IDBRequest<OutboxMedia>);
    return media && media.main instanceof Blob ? media : null;
  } catch (error) {
    warn('get media', error);
    return null;
  }
}

export async function listOutboxRecords(): Promise<OutboxRecord[]> {
  try {
    const records = await run<OutboxRecord[]>([JOBS], 'readonly', META_TIMEOUT_MS, 'list',
      (tx) => tx.objectStore(JOBS).getAll() as IDBRequest<OutboxRecord[]>);
    const list = Array.isArray(records) ? records : [];
    if (list.length === 0) setFlag(false);
    return list;
  } catch (error) {
    warn('list', error);
    return [];
  }
}

export async function deleteOutboxRecord(id: string): Promise<void> {
  try {
    await run([JOBS, MEDIA], 'readwrite', META_TIMEOUT_MS, 'delete', (tx) => {
      tx.objectStore(JOBS).delete(id);
      tx.objectStore(MEDIA).delete(id);
    });
    const remaining = await run<number>([JOBS], 'readonly', META_TIMEOUT_MS, 'count',
      (tx) => tx.objectStore(JOBS).count());
    if (!remaining) setFlag(false);
  } catch (error) {
    warn('delete', error);
  }
}

/** Sign-out: nothing of the old account's drafts, videos or pictures stays on the device. */
export async function purgePublishOutbox(): Promise<void> {
  setFlag(false);
  try {
    if (typeof indexedDB === 'undefined' || !indexedDB) return;
    await withTimeout(new Promise<void>((resolve) => {
      const request = indexedDB.deleteDatabase(DB_NAME);
      request.onsuccess = () => resolve();
      request.onerror = () => resolve();
      request.onblocked = () => resolve();
    }), META_TIMEOUT_MS, 'purge');
  } catch (error) {
    warn('purge', error);
  }
}
