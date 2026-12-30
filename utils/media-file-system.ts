import { Directory, File, Paths } from 'expo-file-system';

import {
  isRelativeMediaUri,
  MEDIA_ROOT_FOLDER,
  type MediaStorageAdapter,
} from './media-storage.ts';

function nativeFileForRelativePath(relativePath: string): File {
  const segments = relativePath.split('/').filter(Boolean);
  return new File(Paths.document, ...segments);
}

/**
 * Resolves a stored relative native path (`media/...`) against the current
 * `Paths.document` directory. Other URIs pass through unchanged.
 */
export function resolveDisplayMediaUriSync(uri: string): string {
  if (isRelativeMediaUri(uri)) {
    return nativeFileForRelativePath(uri).uri;
  }
  return uri;
}

/** Web-only IndexedDB blob loader; always returns `null` on native builds. */
export async function loadManagedMediaBlob(_uri: string): Promise<Blob | null> {
  return null;
}

/** Reads raw bytes for export when `uri` is a managed relative native path. */
export async function readManagedMediaBytes(uri: string): Promise<Uint8Array | null> {
  if (!isRelativeMediaUri(uri)) return null;
  const file = nativeFileForRelativePath(uri);
  if (!file.exists) {
    throw new Error('Local media file not found');
  }
  return file.bytes();
}

/**
 * Native `expo-file-system` storage adapter for trip media. Stores files under
 * `<documents>/media/<tripId>/<placePinId>/<file>` and persists only the
 * portable relative path `media/...`.
 */
export const mediaStorageAdapter: MediaStorageAdapter = {
  saveMedia(sourceUri, relativePath) {
    const source = new File(sourceUri);
    const destination = nativeFileForRelativePath(relativePath);
    const parent = destination.parentDirectory;
    if (!parent.exists) {
      parent.create({ intermediates: true, idempotent: true });
    }
    if (destination.exists) {
      destination.delete();
    }
    source.copySync(destination);
    return relativePath;
  },
  deleteMedia(storedUri) {
    if (!isRelativeMediaUri(storedUri)) return;
    const file = nativeFileForRelativePath(storedUri);
    if (file.exists) {
      file.delete();
    }
  },
  clearAll() {
    const root = new Directory(Paths.document, MEDIA_ROOT_FOLDER);
    if (root.exists) {
      root.delete();
    }
  },
};

/** Writes raw bytes into app documents under `relativePath` and returns the portable relative URI. */
export async function saveBytesToManagedMedia(
  bytes: Uint8Array,
  relativePath: string,
  _mimeType: string,
): Promise<string> {
  const destination = nativeFileForRelativePath(relativePath);
  const parent = destination.parentDirectory;
  if (!parent.exists) {
    parent.create({ intermediates: true, idempotent: true });
  }
  if (destination.exists) {
    destination.delete();
  }
  destination.create({ intermediates: true, overwrite: true });
  destination.write(bytes);
  return relativePath;
}

/** Native builds copy media into app documents and store relative paths. */
export const supportsDurableMedia = true;
