import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import type { MediaItem } from '@/types/trip';

import { mediaStorageAdapter, supportsDurableMedia } from './media-file-system';
import {
  buildPickerOptions,
  getPermissionDeniedFeedback,
  getPickerErrorMessage,
  resolveMediaType,
  type MediaFeedback,
} from './media-picker';
import { persistMediaFiles } from './media-storage';

export type ReplaceMediaResult =
  | { kind: 'replaced'; item: MediaItem; failedToStore: boolean }
  | { kind: 'canceled' }
  | { kind: 'feedback'; feedback: MediaFeedback };

/**
 * Picks a single replacement photo or video from the library and persists it
 * for an existing `MediaItem` in-place (keeping its id, sortOrder, and caption),
 * even when the stop is already at the 4-item limit.
 */
export async function pickAndPersistReplacementMedia({
  tripId,
  placePinId,
  item,
}: {
  tripId: string;
  placePinId: string;
  item: MediaItem;
}): Promise<ReplaceMediaResult> {
  try {
    if (Platform.OS !== 'web') {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      const hasAccess =
        permission.granted ||
        ('accessPrivileges' in permission && permission.accessPrivileges === 'limited');
      if (!hasAccess) {
        return {
          kind: 'feedback',
          feedback: getPermissionDeniedFeedback('gallery', permission.canAskAgain),
        };
      }
    }

    const result = await ImagePicker.launchImageLibraryAsync(buildPickerOptions('gallery', 1));
    if (result.canceled || !result.assets?.length) {
      return { kind: 'canceled' };
    }

    const asset = result.assets[0];
    const uri = typeof asset?.uri === 'string' ? asset.uri.trim() : '';
    if (!uri) {
      return { kind: 'canceled' };
    }

    const candidate: MediaItem = {
      ...item,
      type: resolveMediaType(asset),
      uri,
      unavailable: undefined,
    };

    if (!supportsDurableMedia) {
      return { kind: 'replaced', item: candidate, failedToStore: false };
    }

    try {
      const stored = await persistMediaFiles({
        adapter: mediaStorageAdapter,
        tripId,
        placePinId,
        entries: [{ item: candidate, asset: { ...asset, uri } }],
      });
      return {
        kind: 'replaced',
        item: stored.items[0] ?? candidate,
        failedToStore: stored.failedIds.length > 0,
      };
    } catch {
      return { kind: 'replaced', item: candidate, failedToStore: true };
    }
  } catch (error) {
    return {
      kind: 'feedback',
      feedback: {
        tone: 'error',
        message: getPickerErrorMessage('gallery', error),
      },
    };
  }
}
