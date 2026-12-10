import type { MediaItem } from '@/types/trip';

import { MAX_MEDIA_PER_PLACE } from '../store/trip-state.ts';

export type MediaSource = 'camera' | 'gallery';

export const PLACE_MEDIA_TYPES = ['images', 'videos'] as const;

export interface PickedAssetLike {
  uri?: string | null;
  type?: 'image' | 'video' | 'livePhoto' | 'pairedVideo' | string | null;
  mimeType?: string | null;
  fileName?: string | null;
}

export interface MediaFeedback {
  tone: 'error' | 'info';
  message: string;
  canOpenSettings?: boolean;
}

export interface BuiltMediaResult {
  items: MediaItem[];
  /** Accepted assets in the same order as `items`, used when copying files to disk. */
  acceptedAssets: (PickedAssetLike & { uri: string })[];
  skippedDueToLimit: number;
  skippedInvalid: number;
}

const VIDEO_EXTENSION_PATTERN = /\.(mp4|mov|m4v|webm|mkv|avi|3gp)(?:[?#]|$)/i;

/** Number of additional media items that can still be attached to a place. */
export function remainingMediaSlots(
  currentCount: number,
  max: number = MAX_MEDIA_PER_PLACE,
): number {
  const safeCount = Number.isFinite(currentCount) ? Math.max(0, Math.floor(currentCount)) : 0;
  const safeMax = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : MAX_MEDIA_PER_PLACE;
  return Math.max(0, safeMax - safeCount);
}

/** Classifies a picked asset as photo or video using type, MIME type, and file extension fallbacks. */
export function resolveMediaType(asset: PickedAssetLike): MediaItem['type'] {
  if (asset.type === 'video' || asset.type === 'pairedVideo') {
    return 'video';
  }
  if (asset.type === 'image' || asset.type === 'livePhoto') {
    return 'photo';
  }

  const mime = asset.mimeType?.trim().toLowerCase();
  if (mime?.startsWith('video/')) {
    return 'video';
  }
  if (mime?.startsWith('image/')) {
    return 'photo';
  }

  if (asset.fileName && VIDEO_EXTENSION_PATTERN.test(asset.fileName)) {
    return 'video';
  }
  if (asset.uri && VIDEO_EXTENSION_PATTERN.test(asset.uri)) {
    return 'video';
  }

  return 'photo';
}

/** Options passed to `expo-image-picker` for capturing or picking place media. */
export function buildPickerOptions(source: MediaSource, remainingSlots: number) {
  const safeRemaining = Math.max(1, Math.floor(remainingSlots));

  if (source === 'camera') {
    return {
      mediaTypes: [...PLACE_MEDIA_TYPES] as ('images' | 'videos')[],
      quality: 0.9,
    };
  }

  return {
    mediaTypes: [...PLACE_MEDIA_TYPES] as ('images' | 'videos')[],
    allowsMultipleSelection: safeRemaining > 1,
    selectionLimit: safeRemaining,
    orderedSelection: true,
    quality: 0.9,
  };
}

/**
 * Converts picker assets into store-ready `MediaItem` entries while enforcing
 * the per-place maximum so extra selections never exceed the cap.
 */
export function buildMediaItemsFromAssets({
  placePinId,
  assets,
  existingCount,
  createId,
  nowIso = () => new Date().toISOString(),
  max = MAX_MEDIA_PER_PLACE,
}: {
  placePinId: string;
  assets: readonly PickedAssetLike[];
  existingCount: number;
  createId: () => string;
  nowIso?: () => string;
  max?: number;
}): BuiltMediaResult {
  const remaining = remainingMediaSlots(existingCount, max);
  const validAssets: (PickedAssetLike & { uri: string })[] = [];
  let skippedInvalid = 0;

  for (const asset of assets) {
    const uri = typeof asset.uri === 'string' ? asset.uri.trim() : '';
    if (!uri) {
      skippedInvalid += 1;
      continue;
    }
    validAssets.push({ ...asset, uri });
  }

  const accepted = validAssets.slice(0, remaining);
  const skippedDueToLimit = Math.max(0, validAssets.length - accepted.length);
  const baseOrder = Math.max(0, Math.floor(existingCount));

  const items: MediaItem[] = accepted.map((asset, index) => ({
    id: createId(),
    placePinId,
    type: resolveMediaType(asset),
    uri: asset.uri,
    createdAt: nowIso(),
    sortOrder: baseOrder + index,
  }));

  return { items, acceptedAssets: accepted, skippedDueToLimit, skippedInvalid };
}

/** Clear, actionable feedback when camera or photo library permission is not granted. */
export function getPermissionDeniedFeedback(
  source: MediaSource,
  canAskAgain: boolean,
): MediaFeedback {
  if (source === 'camera') {
    return canAskAgain
      ? {
          tone: 'error',
          message:
            'Camera access is needed to capture photos or videos for this stop. Tap Camera again to allow access.',
          canOpenSettings: false,
        }
      : {
          tone: 'error',
          message:
            'Camera access is turned off for Andia. Enable Camera permission in Settings to capture media here.',
          canOpenSettings: true,
        };
  }

  return canAskAgain
    ? {
        tone: 'error',
        message:
          'Photo library access is needed to choose photos or videos for this stop. Tap Gallery again to allow access.',
        canOpenSettings: false,
      }
    : {
        tone: 'error',
        message:
          'Photo library access is turned off for Andia. Enable Photos permission in Settings to attach media here.',
        canOpenSettings: true,
      };
}

export function getLimitReachedMessage(max: number = MAX_MEDIA_PER_PLACE): string {
  return `Limit reached (${max} of ${max}). Each stop can hold up to ${max} photos or videos.`;
}

export function getPartialLimitMessage(
  addedCount: number,
  skippedCount: number,
  max: number = MAX_MEDIA_PER_PLACE,
): string {
  const addedLabel = addedCount === 1 ? '1 item' : `${addedCount} items`;
  const skippedLabel = skippedCount === 1 ? '1 extra item was' : `${skippedCount} extra items were`;
  return `Added ${addedLabel}. ${skippedLabel} skipped because each stop holds up to ${max}.`;
}

export function getPickerErrorMessage(source: MediaSource, error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const lower = raw.toLowerCase();

  if (lower.includes('unsupported file type')) {
    return 'Only photo and video files can be attached to a stop.';
  }

  if (
    source === 'camera' &&
    (lower.includes('camera not available') ||
      lower.includes('simulator') ||
      lower.includes('no camera'))
  ) {
    return 'Camera is not available on this device. Try picking a photo or video from Gallery instead.';
  }

  return source === 'camera'
    ? 'Could not open the camera right now. Please try again.'
    : 'Could not open your photo library right now. Please try again.';
}
