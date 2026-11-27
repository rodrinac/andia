import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ComponentProps, ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Fonts, Latte } from '@/constants/theme';
import type { TripMapPin } from '@/utils/map-viewport';
import { pinAccessibilityLabel } from '@/utils/pin-marker';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

const isWeb = Platform.OS === 'web';

/**
 * Shared chrome for both map providers: region chip, recenter, and the stop
 * list. The list is trip data, so it stays up when map tiles cannot load.
 */
export function TripMapFrame({
  pins,
  regionLabel,
  tilesUnavailable,
  onRecenter,
  onPinPress,
  children,
}: {
  pins: TripMapPin[];
  regionLabel: string;
  tilesUnavailable: boolean;
  onRecenter: () => void;
  onPinPress?: (pin: TripMapPin) => void;
  children: ReactNode;
}) {
  return (
    <View style={[styles.root, isWeb ? styles.rootWeb : styles.rootNative]} testID="trip-map">
      <View style={styles.mapPane}>
        {children}
        <View pointerEvents="box-none" style={styles.overlay}>
          <View style={styles.chip} testID="map-region-label">
            <Text style={styles.chipText}>{regionLabel}</Text>
          </View>
          {tilesUnavailable ? (
            <View style={styles.offline} testID="map-tiles-offline" accessibilityRole="text">
              <Text style={styles.offlineText}>
                Map tiles are unavailable. Your stops are still listed.
              </Text>
            </View>
          ) : null}
          <Pressable
            testID="map-recenter"
            accessibilityRole="button"
            accessibilityLabel="Recenter map"
            onPress={onRecenter}
            style={({ pressed }) => [styles.recenter, pressed && styles.recenterPressed]}
          >
            <MaterialIcons name="my-location" size={20} color={Latte.mauve} />
          </Pressable>
        </View>
      </View>

      <View style={[styles.list, isWeb ? styles.listWeb : styles.listNative]}>
        <Text style={styles.listTitle}>Stops</Text>
        <ScrollView
          testID="map-pin-list"
          style={styles.listScroll}
          contentContainerStyle={styles.listContent}
        >
          {pins.length === 0 ? (
            <Text style={styles.empty}>
              No stops yet. New ones show up here even without a map connection.
            </Text>
          ) : (
            pins.map((pin) => (
              <Pressable
                key={pin.id}
                testID="map-pin"
                accessibilityRole="button"
                accessibilityLabel={pinAccessibilityLabel(pin)}
                onPress={() => onPinPress?.(pin)}
                style={({ pressed }) => [
                  styles.row,
                  pin.emphasized && styles.rowNext,
                  pressed && styles.rowPressed,
                ]}
              >
                <View
                  style={[
                    styles.bubble,
                    { backgroundColor: pin.color },
                    pin.emphasized && styles.bubbleNext,
                    pin.status === 'skipped' && styles.bubbleSkipped,
                  ]}
                >
                  <MaterialIcons
                    name={pin.icon as MaterialIconName}
                    size={pin.emphasized ? 15 : 13}
                    color={Latte.white}
                  />
                </View>
                <View style={styles.rowCopy}>
                  <Text
                    testID="map-pin-title"
                    style={[styles.rowTitle, pin.status === 'skipped' && styles.rowTitleSkipped]}
                    numberOfLines={1}
                  >
                    {pin.title}
                  </Text>
                  {pin.subtitle ? (
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {pin.subtitle}
                    </Text>
                  ) : null}
                </View>
                {pin.status === 'visited' ? (
                  <MaterialIcons name="check" size={16} color={Latte.green} />
                ) : null}
              </Pressable>
            ))
          )}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    minHeight: 0,
    backgroundColor: Latte.base,
  },
  rootWeb: {
    flexDirection: 'row',
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Latte.surface0,
    backgroundColor: Latte.white,
  },
  rootNative: {
    flexDirection: 'column',
  },
  mapPane: {
    flex: 1,
    minHeight: 240,
    minWidth: 0,
    position: 'relative',
    backgroundColor: Latte.mantle,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  chip: {
    position: 'absolute',
    top: 12,
    left: 12,
    backgroundColor: Latte.white,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: Latte.surface0,
  },
  chipText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '700',
    color: Latte.text,
  },
  offline: {
    position: 'absolute',
    top: 52,
    left: 12,
    right: 64,
    backgroundColor: Latte.white,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Latte.surface0,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  offlineText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: Latte.subtext0,
  },
  recenter: {
    position: 'absolute',
    right: 12,
    bottom: 12,
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: Latte.white,
    borderWidth: 1,
    borderColor: Latte.surface0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recenterPressed: {
    opacity: 0.85,
  },
  list: {
    backgroundColor: Latte.white,
    borderColor: Latte.surface0,
  },
  listNative: {
    maxHeight: 240,
    borderTopWidth: 1,
  },
  listWeb: {
    width: 300,
    borderLeftWidth: 1,
  },
  listTitle: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: Latte.overlay1,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 6,
  },
  listScroll: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 10,
    paddingBottom: 12,
    gap: 6,
  },
  empty: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    color: Latte.subtext0,
    paddingHorizontal: 6,
    paddingVertical: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  rowNext: {
    borderColor: Latte.mauve,
    backgroundColor: Latte.mauve + '10',
  },
  rowPressed: {
    opacity: 0.85,
  },
  bubble: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubbleNext: {
    width: 26,
    height: 26,
    borderRadius: 13,
  },
  bubbleSkipped: {
    opacity: 0.45,
  },
  rowCopy: {
    flex: 1,
    gap: 1,
  },
  rowTitle: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '700',
    color: Latte.text,
  },
  rowTitleSkipped: {
    color: Latte.overlay1,
    textDecorationLine: 'line-through',
  },
  rowMeta: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    color: Latte.subtext0,
  },
});
