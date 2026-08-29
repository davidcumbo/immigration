/**
 * Minimal native IndexedDB key-value wrapper — the storage engine underneath
 * the async React Query persister (queryClient.ts).
 *
 * Deliberately NOT a general-purpose storage abstraction, and deliberately
 * not built on a library: the interface the async persister actually needs
 * (get/set/remove of one serialized string, under one key) is small enough
 * that `idb` or similar would buy nothing a direct `indexedDB.open()` call
 * doesn't already give. One object store, one key per caller, nothing else.
 *
 * FAILS OPEN, ALWAYS. Every exported function resolves rather than rejects on
 * failure (IndexedDB missing, blocked/failed open, quota exceeded, a broken
 * transaction, a stuck request that never fires an event) so a caller can
 * treat "storage unavailable" as "nothing is persisted" rather than a
 * boot-blocking error. This is what "PersistQueryClientProvider swallows a
 * restore failure and renders anyway" (queryClient.ts, QueryProvider.tsx)
 * actually depends on further down: something has to guarantee the promise
 * this module returns SETTLES, because an indexedDB request that never fires
 * `onsuccess`/`onerror` would otherwise hang the query-cache restore forever.
 * `withTimeout` is what makes that guarantee real rather than assumed.
 */

const DB_NAME = 'immih-query-cache';
/**
 * IndexedDB's OWN schema version — the object store's existence, not the
 * shape of what's stored in it. Persisted-query data-shape changes are
 * versioned separately, via CACHE_SCHEMA_VERSION in queryPolicy.ts and the
 * TanStack `buster` option (queryClient.ts): a buster mismatch is handled by
 * the library calling removeClient() on the SAME store, so it never needs a
 * physical schema bump. Bump DB_VERSION only if the object store topology
 * itself ever needs to change (e.g. splitting into multiple stores) — the
 * `onupgradeneeded` handler below would then need real migration logic
 * instead of the current "create it if missing".
 */
const DB_VERSION = 1;
const STORE_NAME = 'kv';

/**
 * Bounds how long a single IndexedDB operation may take before it is treated
 * as failed. Necessary, not defensive-for-its-own-sake: some browsers (older
 * Safari in private-browsing mode, chiefly) can leave an `open()` or
 * transaction request neither resolved nor rejected, and without a ceiling
 * that hangs the query-cache restore — and therefore `isRestoring` — forever.
 */
const OPERATION_TIMEOUT_MS = 3000;

export function isIndexedDbSupported(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    // Some locked-down environments throw on merely referencing the global
    // rather than leaving it undefined.
    return false;
  }
}

function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`indexedDB ${label} timed out`)), OPERATION_TIMEOUT_MS);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); },
    );
  });
}

function openDb(): Promise<IDBDatabase> {
  if (!isIndexedDbSupported()) {
    return Promise.reject(new Error('indexedDB unavailable'));
  }
  return withTimeout(
    new Promise<IDBDatabase>((resolve, reject) => {
      let request: IDBOpenDBRequest;
      try {
        request = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        // Some browsers throw synchronously (rather than reject) in certain
        // private-browsing configurations.
        reject(err);
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('indexedDB open failed'));
      // Fires when another tab holds an open connection to an OLDER version and
      // hasn't closed it — this DB never bumps version at runtime today, but a
      // future DB_VERSION bump could hit this if a stale tab is still open.
      request.onblocked = () => reject(new Error('indexedDB open blocked by another tab'));
    }),
    'open',
  );
}

async function runTransaction<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb();
  try {
    return await withTimeout(
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, mode);
        const request = work(tx.objectStore(STORE_NAME));
        tx.onabort = () => reject(tx.error ?? new Error('indexedDB transaction aborted'));
        tx.onerror = () => reject(tx.error ?? new Error('indexedDB transaction failed'));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('indexedDB request failed'));
      }),
      'transaction',
    );
  } finally {
    db.close();
  }
}

/** Dev-only visibility into storage failures — see queryClient.ts's persister onError for the restore-level equivalent shown in all environments. */
function reportIndexedDbFailure(operation: string, error: unknown): void {
  if (import.meta.env.DEV) {
    console.warn(`[indexedDbStorage] ${operation} failed, continuing without persistence:`, error);
  }
}

export async function idbGetItem(key: string): Promise<string | null> {
  try {
    const value = await runTransaction('readonly', (store) => store.get(key));
    return typeof value === 'string' ? value : null;
  } catch (err) {
    reportIndexedDbFailure('getItem', err);
    return null;
  }
}

export async function idbSetItem(key: string, value: string): Promise<void> {
  try {
    await runTransaction('readwrite', (store) => store.put(value, key));
  } catch (err) {
    // Best-effort, never retried here: a failed write just leaves whatever was
    // previously persisted (or nothing) in place, and the persister's own
    // throttle (createAsyncStoragePersister, 1/second) already bounds write
    // frequency — retrying a quota failure in a loop would only repeat it.
    reportIndexedDbFailure('setItem', err);
  }
}

export async function idbRemoveItem(key: string): Promise<void> {
  try {
    await runTransaction('readwrite', (store) => store.delete(key));
  } catch (err) {
    reportIndexedDbFailure('removeItem', err);
  }
}

/**
 * Best-effort byte size of what is currently persisted under `key`, for
 * measurement/reporting only (see docs/phase6-*.md). Never throws; returns
 * null when the size can't be determined (nothing stored, or storage
 * unavailable) rather than 0, so a caller can distinguish "empty" from
 * "unknown".
 */
export async function idbGetItemSize(key: string): Promise<number | null> {
  const value = await idbGetItem(key);
  return value === null ? null : new Blob([value]).size;
}

/** Exported for indexedDbStorage.test.ts only — the timeout guard is the core failure-safety mechanism and is worth asserting directly rather than only indirectly through a real (slow) hang. */
export const __testing = { withTimeout, OPERATION_TIMEOUT_MS };
