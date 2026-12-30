import type { MediaItem } from '@/types/trip';

import type { PickedAssetLike } from './media-picker.ts';

/** Top-level folder inside the app documents directory (or IndexedDB key prefix) that holds trip media. */
export const MEDIA_ROOT_FOLDER = 'media';

/** URI scheme used on web for media blobs persisted in IndexedDB. */
export const IDB_MEDIA_SCHEME = 'idb://';

/** URI scheme placeholder for collaborator photos stored in R2 before they are cached locally. */
export const SHARED_MEDIA_SCHEME = 'shared-media://';

export const SHARED_TRIP_MEDIA_QUOTA_BYTES = 200 * 1024 * 1024;

/**
 * Platform storage side-effects for trip media.
 * Injected so storage rules stay pure and unit-testable.
 */
export type MediaStorageAdapter = {
  /** Persists `sourceUri` under `relativePath` (`media/<trip>/<place>/<file>`) and returns the durable stored URI. */
  saveMedia(sourceUri: string, relativePath: string, mimeType?: string): Promise<string> | string;
  /** Deletes one managed media item by its stored URI (`media/...` or `idb://media/...`). */
  deleteMedia(storedUri: string): Promise<void> | void;
  /** Clears all managed media stored by the app. */
  clearAll(): Promise<void> | void;
};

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
const LEGACY_ABSOLUTE_MEDIA_PATTERN = /^file:\/\/.*\/(?:Documents|files)\/(media\/[^?#]+)$/;

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

/** True when `value` is a safe relative path under `media/` with no traversal segments. */
export function isSafeRelativeMediaPath(value: string): boolean {
  if (!value.startsWith(`${MEDIA_ROOT_FOLDER}/`)) return false;
  if (value.includes('\\') || hasControlCharacter(value)) return false;
  const segments = value.split('/');
  if (segments.length < 2) return false;
  return segments.every((segment) => segment.length > 0 && segment !== '.' && segment !== '..');
}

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

/** `media/<tripId>/<placePinId>/<fileName>` — relative path stored on native builds. */
export function buildRelativeMediaPath(
  tripId: string,
  placePinId: string,
  fileName: string,
): string {
  return `${MEDIA_ROOT_FOLDER}/${sanitizePathSegment(tripId, 'trip')}/${sanitizePathSegment(placePinId, 'place')}/${fileName.replace(/^\/+/, '')}`;
}

/** `idb://media/<tripId>/<placePinId>/<fileName>` — URI stored on web builds backed by IndexedDB. */
export function buildIdbMediaUri(relativePath: string): string {
  return `${IDB_MEDIA_SCHEME}${relativePath.replace(/^\/+/, '')}`;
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

/** True for native relative media paths (`media/...`). */
export function isRelativeMediaUri(uri: string): boolean {
  return typeof uri === 'string' && isSafeRelativeMediaPath(uri);
}

/** True for web IndexedDB media URIs (`idb://media/...`). */
export function isIdbMediaUri(uri: string): boolean {
  return (
    typeof uri === 'string' &&
    uri.startsWith(IDB_MEDIA_SCHEME) &&
    isSafeRelativeMediaPath(uri.slice(IDB_MEDIA_SCHEME.length))
  );
}

/** Returns the IndexedDB object key (`media/...`) for a valid `idb://` media URI. */
export function extractIdbMediaKey(uri: string): string | null {
  if (!isIdbMediaUri(uri)) return null;
  return uri.slice(IDB_MEDIA_SCHEME.length);
}

/** True only for files this app manages (`media/...` on native or `idb://media/...` on web). */
export function isManagedMediaUri(uri: string): boolean {
  return isRelativeMediaUri(uri) || isIdbMediaUri(uri);
}

/** True for browser session-only object URLs (`blob:...`). */
export function isEphemeralBlobUri(uri: string): boolean {
  return typeof uri === 'string' && uri.trim().toLowerCase().startsWith('blob:');
}

/** Builds a placeholder URI for a remote shared photo stored in Cloudflare R2. */
export function buildSharedMediaUri(localTripId: string, mediaId: string): string {
  return `${SHARED_MEDIA_SCHEME}${sanitizePathSegment(localTripId, 'trip')}/${sanitizePathSegment(mediaId, 'media')}`;
}

/** True when `uri` references a remote shared photo not yet cached locally. */
export function isSharedMediaUri(uri: string): boolean {
  return typeof uri === 'string' && uri.startsWith(SHARED_MEDIA_SCHEME);
}

/** Parses `shared-media://<localTripId>/<mediaId>` into its components. */
export function parseSharedMediaUri(uri: string): { localTripId: string; mediaId: string } | null {
  if (!isSharedMediaUri(uri)) return null;
  const rest = uri.slice(SHARED_MEDIA_SCHEME.length);
  const parts = rest.split('/').filter(Boolean);
  if (parts.length !== 2) return null;
  return { localTripId: parts[0], mediaId: parts[1] };
}

/** Formats shared-trip R2 byte usage cleanly, e.g. `"12.4 of 200 MB"`. */
export function formatMediaStorageUsage(
  bytes: number,
  quotaBytes = SHARED_TRIP_MEDIA_QUOTA_BYTES,
): string {
  const safeBytes = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  const mb = safeBytes / (1024 * 1024);
  const quotaMb = Math.round(quotaBytes / (1024 * 1024));
  return `${mb.toFixed(1)} of ${quotaMb} MB`;
}

/**
 * Converts legacy absolute app-container media URIs (iOS `.../Documents/media/...`
 * and Android `.../files/media/...`) into portable relative `media/...` paths.
 * External or non-managed URIs are returned unchanged.
 */
export function migrateLegacyAbsoluteMediaUri(uri: string): string {
  if (typeof uri !== 'string') return uri;
  const trimmed = uri.trim();
  if (isRelativeMediaUri(trimmed) || isIdbMediaUri(trimmed)) {
    return trimmed;
  }
  const match = LEGACY_ABSOLUTE_MEDIA_PATTERN.exec(trimmed);
  if (match && isSafeRelativeMediaPath(match[1])) {
    return match[1];
  }
  return uri;
}

/**
 * Persists each picked asset through the platform storage adapter under
 * `media/<tripId>/<placePinId>/<mediaId>.<ext>` and points each `MediaItem` at
 * the durable stored URI. Items that fail to save keep their original picker URI
 * so the traveler still sees them for the current session.
 */
export async function persistMediaFiles({
  adapter,
  tripId,
  placePinId,
  entries,
}: {
  adapter: MediaStorageAdapter;
  tripId: string;
  placePinId: string;
  entries: readonly MediaStorageEntry[];
}): Promise<PersistedMediaResult> {
  if (entries.length === 0) return { items: [], failedIds: [] };

  const items: MediaItem[] = [];
  const failedIds: string[] = [];

  for (const { item, asset } of entries) {
    const fileName = buildStoredFileName(item.id, inferFileExtension(asset, item.type));
    const relativePath = buildRelativeMediaPath(tripId, placePinId, fileName);

    try {
      const storedUri = await adapter.saveMedia(
        item.uri,
        relativePath,
        asset.mimeType ?? undefined,
      );
      items.push({ ...item, uri: storedUri });
    } catch {
      failedIds.push(item.id);
      items.push(item);
    }
  }

  return { items, failedIds };
}

/** Best-effort deletion of managed media items; unmanaged URIs are ignored. */
export async function removeStoredMediaFiles(
  adapter: MediaStorageAdapter,
  uris: readonly string[],
): Promise<void> {
  const seen = new Set<string>();

  for (const uri of uris) {
    if (!isManagedMediaUri(uri) || seen.has(uri)) continue;
    seen.add(uri);
    try {
      await adapter.deleteMedia(uri);
    } catch {
      // A missing or locked file must never break the UI flow.
    }
  }
}

/** Deletes all managed media stored by the app, used when all trip data is cleared. */
export async function removeAllStoredMedia(adapter: MediaStorageAdapter): Promise<void> {
  try {
    await adapter.clearAll();
  } catch {
    // Nothing to clean up.
  }
}

export function getPersistenceFailureMessage(failedCount: number): string {
  const label = failedCount === 1 ? '1 item' : `${failedCount} items`;
  return `${label} could not be saved to this device. It stays visible for now but may be lost after closing the app.`;
}

/** Shown only when persistent browser storage (IndexedDB) is unavailable. */
export const UNSUPPORTED_STORAGE_NOTE =
  'Persistent storage is unavailable in this browser, so photos and videos stay available only for this session.';
