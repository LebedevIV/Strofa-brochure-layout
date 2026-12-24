/**
 * Minimal, zero-dependency IndexedDB key-value store for large local browser data
 * (chapbook projects, recent history, embedded illustrations, backup snapshots).
 *
 * Works across desktop & mobile browsers (Chrome, Safari/iOS, Firefox, Edge),
 * providing tens to hundreds of megabytes instead of localStorage's ~5-10 MB cap.
 * Every operation fails gracefully and returns a safe fallback so privacy modes
 * or restricted file:// origins never throw unhandled exceptions.
 */

export const STROFA_IDB_NAME = 'strofa_local_db_v1';
export const STROFA_IDB_VERSION = 1;
export const STROFA_IDB_STORE = 'kv';

export const IDB_KEYS = {
  RECENT_PROJECTS: 'recent_projects_v1',
  ACTIVE_DRAFT: 'active_draft_v1',
  PROJECT_SNAPSHOTS: 'project_snapshots_v1',
} as const;

export interface AsyncKeyValueStore {
  get: <T>(key: string) => Promise<T | undefined>;
  set: <T>(key: string, value: T) => Promise<boolean>;
  delete: (key: string) => Promise<boolean>;
}

let cachedDbPromise: Promise<IDBDatabase | null> | null = null;

export function isIndexedDbAvailable(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined' && window.indexedDB !== null;
  } catch {
    return false;
  }
}

function openStrofaDb(): Promise<IDBDatabase | null> {
  if (!isIndexedDbAvailable()) return Promise.resolve(null);
  if (cachedDbPromise) return cachedDbPromise;

  cachedDbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = window.indexedDB.open(STROFA_IDB_NAME, STROFA_IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STROFA_IDB_STORE)) {
          db.createObjectStore(STROFA_IDB_STORE);
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        // Close gracefully if another tab triggers a version change or deletion
        db.onversionchange = () => {
          db.close();
          cachedDbPromise = null;
        };
        resolve(db);
      };
      request.onerror = () => {
        cachedDbPromise = null;
        resolve(null);
      };
      request.onblocked = () => {
        cachedDbPromise = null;
        resolve(null);
      };
    } catch {
      cachedDbPromise = null;
      resolve(null);
    }
  });

  return cachedDbPromise;
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openStrofaDb();
  if (!db) return undefined;
  return new Promise<T | undefined>((resolve) => {
    try {
      const tx = db.transaction(STROFA_IDB_STORE, 'readonly');
      const store = tx.objectStore(STROFA_IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

export async function idbSet<T>(key: string, value: T): Promise<boolean> {
  const db = await openStrofaDb();
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STROFA_IDB_STORE, 'readwrite');
      const store = tx.objectStore(STROFA_IDB_STORE);
      store.put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function idbDelete(key: string): Promise<boolean> {
  const db = await openStrofaDb();
  if (!db) return false;
  return new Promise<boolean>((resolve) => {
    try {
      const tx = db.transaction(STROFA_IDB_STORE, 'readwrite');
      const store = tx.objectStore(STROFA_IDB_STORE);
      store.delete(key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export const defaultAsyncStore: AsyncKeyValueStore = {
  get: idbGet,
  set: idbSet,
  delete: idbDelete,
};

let persistRequested = false;

/**
 * Silently hints mobile & desktop browsers (e.g. Safari/iOS, Chrome Android)
 * not to evict local chapbook data during storage pressure.
 */
export async function requestPersistentStorage(): Promise<boolean> {
  if (persistRequested) return false;
  persistRequested = true;
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
      return false;
    }
    const already = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    if (already) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}
