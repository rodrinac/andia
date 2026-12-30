import { buildIdbMediaUri, extractIdbMediaKey, type MediaStorageAdapter } from './media-storage.ts';

const DB_NAME = 'andia_media';
const DB_VERSION = 1;
const STORE_NAME = 'blobs';

let dbPromise: Promise<IDBDatabase> | null = null;

function openMediaDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable in this browser.'));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => {
        dbPromise = null;
      };
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };

    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open IndexedDB media store.'));
    };
  });

  return dbPromise;
}

async function runTransaction<T>(
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openMediaDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const store = tx.objectStore(STORE_NAME);
    const request = executor(store);
    let requestResult: T;
    let settled = false;

    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      reject(error instanceof Error ? error : new Error('IndexedDB media transaction failed.'));
    };

    request.onsuccess = () => {
      requestResult = request.result;
    };
    request.onerror = () => {
      fail(request.error);
    };
    tx.oncomplete = () => {
      if (settled) return;
      settled = true;
      resolve(requestResult);
    };
    tx.onerror = () => {
      fail(tx.error);
    };
    tx.onabort = () => {
      fail(tx.error ?? new Error('IndexedDB media transaction aborted.'));
    };
  });
}

async function fetchSourceBlob(sourceUri: string, mimeType?: string): Promise<Blob> {
  const response = await fetch(sourceUri);
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const blob = await response.blob();
  if (!blob.type && mimeType) {
    return new Blob([blob], { type: mimeType });
  }
  return blob;
}

/** Web URIs are resolved asynchronously from IndexedDB via `useResolvedMediaUri`. */
export function resolveDisplayMediaUriSync(uri: string): string {
  return uri;
}

/** Loads a stored web media blob by its `idb://media/...` URI. */
export async function loadManagedMediaBlob(uri: string): Promise<Blob | null> {
  const key = extractIdbMediaKey(uri);
  if (!key) return null;
  const value = await runTransaction('readonly', (store) => store.get(key));
  return value instanceof Blob ? value : null;
}

/** Reads raw bytes for export when `uri` is a managed `idb://media/...` URI. */
export async function readManagedMediaBytes(uri: string): Promise<Uint8Array | null> {
  if (!extractIdbMediaKey(uri)) return null;
  const blob = await loadManagedMediaBlob(uri);
  if (!blob) {
    throw new Error('Stored media file not found in browser storage');
  }
  return new Uint8Array(await blob.arrayBuffer());
}

/** Web IndexedDB storage adapter for trip media. */
export const mediaStorageAdapter: MediaStorageAdapter = {
  async saveMedia(sourceUri, relativePath, mimeType) {
    const blob = await fetchSourceBlob(sourceUri, mimeType);
    await runTransaction('readwrite', (store) => store.put(blob, relativePath));
    return buildIdbMediaUri(relativePath);
  },
  async deleteMedia(storedUri) {
    const key = extractIdbMediaKey(storedUri);
    if (!key) return;
    await runTransaction('readwrite', (store) => store.delete(key));
  },
  async clearAll() {
    await runTransaction('readwrite', (store) => store.clear());
  },
};

/** Stores raw bytes in IndexedDB under `relativePath` and returns the `idb://media/...` URI. */
export async function saveBytesToManagedMedia(
  bytes: Uint8Array,
  relativePath: string,
  mimeType: string,
): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mimeType || 'image/jpeg' });
  await runTransaction('readwrite', (store) => store.put(blob, relativePath));
  return buildIdbMediaUri(relativePath);
}

/** Avoids static SSR hydration mismatch while detecting missing IndexedDB in browsers. */
export const supportsDurableMedia =
  typeof window === 'undefined' ? true : typeof indexedDB !== 'undefined';
