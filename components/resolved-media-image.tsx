import { Image, type ImageContentFit, type ImageStyle } from 'expo-image';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Latte } from '@/constants/theme';
import { useResolvedMediaUri } from '@/hooks/use-resolved-media-uri';

type ResolvedMediaImageProps = {
  uri: string;
  style?: StyleProp<ImageStyle>;
  contentFit?: ImageContentFit;
  accessibilityLabel?: string;
  testID?: string;
};

/**
 * Renders an `expo-image` `<Image>` once a persisted media URI (native relative
 * `media/...` or web `idb://media/...`) resolves to a displayable URI.
 */
export function ResolvedMediaImage({
  uri,
  style,
  contentFit = 'cover',
  accessibilityLabel,
  testID,
}: ResolvedMediaImageProps) {
  const resolved = useResolvedMediaUri(uri);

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
    />
  );
}

const styles = StyleSheet.create({
  placeholder: {
    backgroundColor: Latte.mantle,
  },
});
