import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image, type ImageContentFit, type ImageStyle } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';

import { Latte } from '@/constants/theme';
import { useResolvedMediaUri } from '@/hooks/use-resolved-media-uri';
import { useSyncActions } from '@/store/sync-store';
import type { MediaItem } from '@/types/trip';
import { isSharedMediaUri } from '@/utils/media-storage';

export type UnavailableMediaPlaceholderProps = {
  variant?: 'tile' | 'viewer';
  style?: StyleProp<ViewStyle>;
  onRemove?: () => void;
  onReadd?: () => void;
};

/**
 * Fallback rendered instead of a broken image when a persisted media item is
 * unavailable (e.g. an expired web `blob:` URI or a missing file/IndexedDB blob).
 */
export function UnavailableMediaPlaceholder({
  variant = 'tile',
  style,
  onRemove,
  onReadd,
}: UnavailableMediaPlaceholderProps) {
  const isViewer = variant === 'viewer';

  return (
    <View
      testID="media-unavailable"
      style={[
        styles.unavailableRoot,
        isViewer ? styles.unavailableViewer : styles.unavailableTile,
        style,
      ]}
    >
      <MaterialIcons
        name="broken-image"
        size={isViewer ? 42 : 20}
        color={isViewer ? Latte.overlay0 : Latte.overlay1}
      />
      <Text
        style={[
          styles.unavailableLabel,
          isViewer ? styles.unavailableLabelViewer : styles.unavailableLabelTile,
        ]}
        numberOfLines={2}
      >
        Media unavailable
      </Text>
      {onReadd || onRemove ? (
        <View style={[styles.actionsRow, isViewer && styles.actionsRowViewer]}>
          {onReadd ? (
            <Pressable
              testID="media-unavailable-readd"
              accessibilityRole="button"
              accessibilityLabel="Add media again"
              onPress={onReadd}
              hitSlop={4}
              style={({ pressed }) => [
                styles.actionButton,
                isViewer ? styles.readdButtonViewer : styles.readdButtonTile,
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.actionText,
                  isViewer ? styles.readdTextViewer : styles.readdTextTile,
                ]}
              >
                Add again
              </Text>
            </Pressable>
          ) : null}
          {onRemove ? (
            <Pressable
              testID="media-unavailable-remove"
              accessibilityRole="button"
              accessibilityLabel="Remove unavailable media"
              onPress={onRemove}
              hitSlop={4}
              style={({ pressed }) => [
                styles.actionButton,
                isViewer ? styles.removeButtonViewer : styles.removeButtonTile,
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.actionText,
                  isViewer ? styles.removeTextViewer : styles.removeTextTile,
                ]}
              >
                Remove
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

type ResolvedMediaImageProps = {
  uri: string;
  mediaItem?: MediaItem;
  tripId?: string;
  unavailable?: boolean;
  variant?: 'tile' | 'viewer';
  style?: StyleProp<ImageStyle>;
  contentFit?: ImageContentFit;
  accessibilityLabel?: string;
  testID?: string;
  onRemove?: () => void;
  onReadd?: () => void;
  onUnavailable?: () => void;
};

/**
 * Renders an `expo-image` `<Image>` once a persisted media URI (native relative
 * `media/...`, web `idb://media/...`, or remote `shared-media://...`) resolves
 * to a displayable URI. For remote shared photos, loads the cached thumbnail first
 * in tiles and downloads the full-res original on demand in the viewer.
 */
export function ResolvedMediaImage({
  uri,
  mediaItem,
  tripId,
  unavailable = false,
  variant = 'tile',
  style,
  contentFit = 'cover',
  accessibilityLabel,
  testID,
  onRemove,
  onReadd,
  onUnavailable,
}: ResolvedMediaImageProps) {
  const { resolveSharedMediaFile } = useSyncActions();
  const isRemotePlaceholder = isSharedMediaUri(uri);
  const cachedThumb =
    mediaItem?.thumbUri && !isSharedMediaUri(mediaItem.thumbUri) ? mediaItem.thumbUri : null;
  const effectiveSourceUri =
    variant === 'tile' ? (cachedThumb ?? uri) : isRemotePlaceholder ? (cachedThumb ?? uri) : uri;
  const shouldDownloadThumb = Boolean(
    tripId && mediaItem && variant === 'tile' && isRemotePlaceholder && !cachedThumb,
  );
  const shouldDownloadOriginal = Boolean(
    tripId && mediaItem && variant === 'viewer' && isRemotePlaceholder,
  );
  const [downloadFailedKey, setDownloadFailedKey] = useState<string | null>(null);
  const mediaId = mediaItem?.id;
  const mediaPlacePinId = mediaItem?.placePinId;
  const mediaUri = mediaItem?.uri;
  const mediaThumbUri = mediaItem?.thumbUri;
  const downloadKey = `${tripId ?? ''}:${mediaId ?? ''}:${variant}`;

  useEffect(() => {
    if (unavailable || !tripId || !mediaId || !mediaPlacePinId) return;
    if (!shouldDownloadThumb && !shouldDownloadOriginal) return;

    let cancelled = false;
    const targetVariant = shouldDownloadOriginal ? 'original' : 'thumb';
    resolveSharedMediaFile(tripId, mediaId, targetVariant, {
      placePinId: mediaPlacePinId,
      uri: mediaUri,
      thumbUri: mediaThumbUri,
    }).then((storedUri) => {
      if (!cancelled && !storedUri) {
        setDownloadFailedKey(downloadKey);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    downloadKey,
    mediaId,
    mediaPlacePinId,
    mediaThumbUri,
    mediaUri,
    resolveSharedMediaFile,
    shouldDownloadOriginal,
    shouldDownloadThumb,
    tripId,
    unavailable,
  ]);

  const waitingForRemote =
    isSharedMediaUri(effectiveSourceUri) &&
    downloadFailedKey !== downloadKey &&
    (shouldDownloadThumb || shouldDownloadOriginal);

  const resolved = useResolvedMediaUri(
    effectiveSourceUri,
    unavailable || isSharedMediaUri(effectiveSourceUri),
  );
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const onUnavailableRef = useRef(onUnavailable);

  useEffect(() => {
    onUnavailableRef.current = onUnavailable;
  }, [onUnavailable]);

  useEffect(() => {
    if (
      !unavailable &&
      !waitingForRemote &&
      !isRemotePlaceholder &&
      resolved.status === 'unavailable'
    ) {
      onUnavailableRef.current?.();
    }
  }, [unavailable, waitingForRemote, isRemotePlaceholder, resolved.status, uri]);

  if (waitingForRemote) {
    return (
      <View
        testID="media-loading-placeholder"
        style={[
          style as StyleProp<ViewStyle>,
          styles.placeholder,
          variant === 'viewer' ? styles.viewerLoading : styles.tileLoading,
        ]}
      >
        <ActivityIndicator size={variant === 'viewer' ? 'large' : 'small'} color={Latte.mauve} />
      </View>
    );
  }

  const remoteFailedWithoutCache =
    isSharedMediaUri(effectiveSourceUri) && downloadFailedKey === downloadKey;
  const imageFailed = failedUri !== null && failedUri === resolved.uri;

  if (unavailable || remoteFailedWithoutCache || resolved.status === 'unavailable' || imageFailed) {
    return (
      <UnavailableMediaPlaceholder
        variant={variant}
        style={style as StyleProp<ViewStyle>}
        onRemove={onRemove}
        onReadd={onReadd}
      />
    );
  }

  if (resolved.status !== 'ready' || !resolved.uri) {
    return <View style={[style as StyleProp<ViewStyle>, styles.placeholder]} />;
  }

  return (
    <Image
      testID={testID}
      source={{ uri: resolved.uri }}
      style={style}
      contentFit={contentFit}
      accessibilityLabel={accessibilityLabel}
      onError={() => {
        setFailedUri(resolved.uri);
        onUnavailableRef.current?.();
      }}
    />
  );
}

const styles = StyleSheet.create({
  placeholder: {
    backgroundColor: Latte.mantle,
  },
  tileLoading: {
    flex: 1,
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewerLoading: {
    flex: 1,
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Latte.text,
  },
  unavailableRoot: {
    flex: 1,
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unavailableTile: {
    backgroundColor: Latte.mantle,
    paddingHorizontal: 8,
    paddingVertical: 8,
    gap: 5,
  },
  unavailableViewer: {
    backgroundColor: Latte.text,
    paddingHorizontal: 24,
    paddingVertical: 20,
    gap: 12,
  },
  unavailableLabel: {
    textAlign: 'center',
    fontWeight: '700',
  },
  unavailableLabelTile: {
    fontSize: 11,
    lineHeight: 14,
    color: Latte.subtext0,
  },
  unavailableLabelViewer: {
    fontSize: 16,
    lineHeight: 22,
    color: Latte.white,
  },
  actionsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    marginTop: 2,
  },
  actionsRowViewer: {
    gap: 10,
    marginTop: 4,
  },
  actionButton: {
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  readdButtonTile: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: Latte.mauve + '1c',
    borderWidth: 1,
    borderColor: Latte.mauve + '55',
  },
  removeButtonTile: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    backgroundColor: Latte.white,
    borderWidth: 1,
    borderColor: Latte.surface1,
  },
  readdButtonViewer: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: Latte.mauve,
  },
  removeButtonViewer: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: Latte.overlay0,
  },
  actionText: {
    fontWeight: '700',
  },
  readdTextTile: {
    fontSize: 10,
    color: Latte.mauve,
  },
  removeTextTile: {
    fontSize: 10,
    color: Latte.red,
  },
  readdTextViewer: {
    fontSize: 14,
    color: Latte.white,
  },
  removeTextViewer: {
    fontSize: 14,
    color: Latte.white,
  },
  pressed: {
    opacity: 0.72,
  },
});
