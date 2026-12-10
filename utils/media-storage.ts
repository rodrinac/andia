import type { MediaItem } from '@/types/trip';

import type { PickedAssetLike } from './media-picker.ts';

/** Top-level folder inside the app documents directory that holds trip media. */
export const MEDIA_ROOT_FOLDER = 'media';

/**
 * Side-effects used to move picked files into the app's documents directory.
 * Injected so the storage rules stay pure and unit-testable.
 */
export interface MediaStorageAdapter {
  ensureDirectory(uri: string): void;
  copyFile(sourceUri: string, destinationUri: string): void;
  deleteFile(uri: string): void;
  deleteDirectory(uri: string): void;
}

export interface MediaStorageEntry {
  item: MediaItem;
  asset: PickedAssetLike;
}

export interface PersistedMediaResult {
  items: MediaItem[];
  failedIds: string[];
}

const VIDEO_EXTENSION_PATTERN = /^\.(mp4|mov|m4v|webm|mkv|avi|3gp)$/i;
const SAFE_SEGMENT_PATTERN = /[^a-zA-Z0-9_-]+/g;

/** Keeps folder and file names portable across iOS, Android, and Windows. */
export function sanitizePathSegment(value: string, fallback = 'unknown'): string {
  const cleaned = value
    .trim()
    .replace(SAFE_SEGMENT_PATTERN, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return fallback;
  return cleaned.slice(0, 80);
}

/** Removes trailing slashes so stored URIs can be compared with directory URIs. */
export function normalizeDirectoryUri(uri: string): string {
  return uri.replace(/\/+$/, '');
}

/** `.../media/<tripId>/<placePinId>/` – one folder per trip, then per stop. */
export function buildPlaceMediaDirectoryUri(
  rootUri: string,
  tripId: string,
  placePinId: string,
): string {
  const root = normalizeDirectoryUri(rootUri);
  return `${root}/${sanitizePathSegment(tripId, 'trip')}/${sanitizePathSegment(placePinId, 'place')}/`;
}

export function joinUri(directoryUri: string, fileName: string): string {
  return `${normalizeDirectoryUri(directoryUri)}/${fileName.replace(/^\/+/, '')}`;
}

/** Picks a copy extension from the file name, MIME type, or asset type. */
export function inferFileExtension(asset: PickedAssetLike, type: MediaItem['type']): string {
  const fromName = asset.fileName?.trim().match(/\.[a-zA-Z0-9]{1,5}$/)?.[0];
  if (fromName) {
    const lower = fromName.toLowerCase();
    if (type === 'video') return VIDEO_EXTENSION_PATTERN.test(lower) ? lower : '.mp4';
    return VIDEO_EXTENSION_PATTERN.test(lower) ? '.jpg' : lower;
  }

  const mime = asset.mimeType?.trim().toLowerCase();
  if (mime) {
    if (mime === 'image/png') return '.png';
    if (mime === 'image/webp') return '.webp';
    if (mime === 'image/heic' || mime === 'image/heif') return '.heic';
    if (mime === 'video/quicktime') return '.mov';
    if (mime === 'video/webm') return '.webm';
  }

  return type === 'video' ? '.mp4' : '.jpg';
}

export function buildStoredFileName(mediaId: string, extension: string): string {
  return `${sanitizePathSegment(mediaId, 'media')}${extension}`;
}

/** True only for files this app copied into its own media folder. */
export function isManagedMediaUri(uri: string, rootUri: string): boolean {
  const root = `${normalizeDirectoryUri(rootUri)}/`;
  return typeof uri === 'string' && uri.startsWith(root);
}

/**
 * Copies each picked file into `<root>/<tripId>/<placePinId>/` and points the
 * `MediaItem` at the durable copy. Files that fail to copy keep their original
 * picker URI so the traveler still sees them for the current session.
 */
export function persistMediaFiles({
  adapter,
  rootUri,
  tripId,
  placePinId,
  entries,
}: {
  adapter: MediaStorageAdapter;
  rootUri: string;
  tripId: string;
  placePinId: string;
  entries: readonly MediaStorageEntry[];
}): PersistedMediaResult {
  if (entries.length === 0) return { items: [], failedIds: [] };

  const directoryUri = buildPlaceMediaDirectoryUri(rootUri, tripId, placePinId);
  const items: MediaItem[] = [];
  const failedIds: string[] = [];

  let directoryReady = false;
  try {
    adapter.ensureDirectory(normalizeDirectoryUri(rootUri));
    adapter.ensureDirectory(directoryUri);
    directoryReady = true;
  } catch {
    directoryReady = false;
  }

  for (const { item, asset } of entries) {
    if (!directoryReady) {
      failedIds.push(item.id);
      items.push(item);
      continue;
    }

    const fileName = buildStoredFileName(item.id, inferFileExtension(asset, item.type));
    const destinationUri = joinUri(directoryUri, fileName);

    try {
      adapter.copyFile(item.uri, destinationUri);
      items.push({ ...item, uri: destinationUri });
    } catch {
      failedIds.push(item.id);
      items.push(item);
    }
  }

  return { items, failedIds };
}

/** Best-effort deletion of stored copies; URIs outside the media folder are ignored. */
export function removeStoredMediaFiles(
  adapter: MediaStorageAdapter,
  rootUri: string,
  uris: readonly string[],
): void {
  const seen = new Set<string>();

  for (const uri of uris) {
    if (!isManagedMediaUri(uri, rootUri) || seen.has(uri)) continue;
    seen.add(uri);
    try {
      adapter.deleteFile(uri);
    } catch {
      // A missing or locked file must never break the UI flow.
    }
  }
}

/** Deletes the whole media folder, used when all trip data is cleared. */
export function removeAllStoredMedia(adapter: MediaStorageAdapter, rootUri: string): void {
  try {
    adapter.deleteDirectory(normalizeDirectoryUri(rootUri));
  } catch {
    // Nothing to clean up.
  }
}

export function getPersistenceFailureMessage(failedCount: number): string {
  const label = failedCount === 1 ? '1 item' : `${failedCount} items`;
  return `${label} could not be saved to this device. It stays visible for now but may be lost after closing the app.`;
}

/** Web has no durable file API here, so picked media lasts for the browser session. */
export const WEB_MEDIA_SESSION_NOTE =
  'On the web, photos and videos stay available only for this browser session.';
