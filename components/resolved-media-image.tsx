import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Image, type ImageContentFit, type ImageStyle } from 'expo-image';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Latte } from '@/constants/theme';
import { useResolvedMediaUri } from '@/hooks/use-resolved-media-uri';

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
 * `media/...` or web `idb://media/...`) resolves to a displayable URI, or shows
 * an unavailable placeholder if the file is missing or fails to load.
 */
export function ResolvedMediaImage({
  uri,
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
  const resolved = useResolvedMediaUri(uri, unavailable);
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const onUnavailableRef = useRef(onUnavailable);

  useEffect(() => {
    onUnavailableRef.current = onUnavailable;
  }, [onUnavailable]);

  useEffect(() => {
    if (!unavailable && resolved.status === 'unavailable') {
      onUnavailableRef.current?.();
    }
  }, [unavailable, resolved.status, uri]);

  const imageFailed = failedUri !== null && failedUri === resolved.uri;

  if (unavailable || resolved.status === 'unavailable' || imageFailed) {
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
