import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useState, type ComponentProps, type ReactNode } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { Colors, Fonts, Latte, Layout } from '@/constants/theme';
import type { TripMapPin } from '@/utils/map-viewport';
import { pinAccessibilityLabel } from '@/utils/pin-marker';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

const isWeb = Platform.OS === 'web';

/**
 * Shared chrome for both map providers: rounded map surface, region chip, recenter,
 * and a quiet collapsible sectioned stop list. The list is trip data, so it stays
 * available even when map tiles cannot load.
 */
export function TripMapFrame({
  pins,
  regionLabel,
  tilesUnavailable,
  locationHint,
  recenterLabel = 'Recenter map',
  floatingCard,
  emptyMessage,
  onClearFilters,
  onRecenter,
  onPinPress,
  children,
}: {
  pins: TripMapPin[];
  regionLabel: string;
  tilesUnavailable: boolean;
  locationHint?: string;
  recenterLabel?: string;
  floatingCard?: ReactNode;
  emptyMessage?: string;
  onClearFilters?: () => void;
  onRecenter: () => void;
  onPinPress?: (pin: TripMapPin) => void;
  children: ReactNode;
}) {
  const { width } = useWindowDimensions();
  const sideList = width >= Layout.desktopBreakpoint;
  const [stopsCollapsed, setStopsCollapsed] = useState(false);
  const theme = Colors.light;

  return (
    <View
      style={[
        styles.root,
        { backgroundColor: theme.canvas },
        sideList ? styles.rootRow : styles.rootColumn,
      ]}
      testID="trip-map"
    >
      <View style={[styles.mapPane, { backgroundColor: theme.canvasMuted }]}>
        {children}
        <View pointerEvents="box-none" style={styles.overlay}>
          <View style={styles.chip} testID="map-region-label">
            <Text style={[styles.chipText, { color: theme.text }]}>{regionLabel}</Text>
          </View>
          {tilesUnavailable || locationHint ? (
            <View pointerEvents="none" style={styles.bannerStack}>
              {tilesUnavailable ? (
                <View style={styles.offline} testID="map-tiles-offline" accessibilityRole="text">
                  <Text style={[styles.offlineText, { color: theme.muted }]}>
                    Map tiles are unavailable. Your stops are still listed.
                  </Text>
                </View>
              ) : null}
              {locationHint ? (
                <View style={styles.offline} testID="map-location-hint" accessibilityRole="text">
                  <Text style={[styles.offlineText, { color: theme.muted }]}>{locationHint}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
          <Pressable
            testID="map-recenter"
            accessibilityRole="button"
            accessibilityLabel={recenterLabel}
            onPress={onRecenter}
            style={({ pressed }) => [styles.recenter, pressed && styles.pressed]}
          >
            <MaterialIcons name="my-location" size={20} color={theme.pillText} />
          </Pressable>
          {floatingCard ? (
            <View pointerEvents="box-none" style={styles.floatingSlot}>
              <View pointerEvents="box-none" style={isWeb && styles.floatingSlotInnerWeb}>
                {floatingCard}
              </View>
            </View>
          ) : null}
        </View>
      </View>

      <View
        style={[
          styles.list,
          sideList
            ? styles.listSide
            : stopsCollapsed
              ? styles.listBelowCollapsed
              : styles.listBelow,
        ]}
      >
        <Pressable
          testID="map-stops-header"
          accessibilityRole="button"
          accessibilityLabel="Stops"
          accessibilityState={{ expanded: !stopsCollapsed }}
          aria-expanded={!stopsCollapsed}
          onPress={() => setStopsCollapsed((current) => !current)}
          style={({ pressed }) => [styles.sectionHeader, pressed && styles.pressed]}
        >
          <View style={styles.sectionHeaderLeft}>
            <Text style={[styles.listTitle, { color: theme.sectionHeader }]}>Stops</Text>
            <View style={stopsCollapsed ? styles.chevronCollapsed : styles.chevronExpanded}>
              <MaterialIcons name="keyboard-arrow-down" size={18} color={theme.sectionHeader} />
            </View>
          </View>
          {pins.length > 0 ? (
            <Text style={[styles.countLabel, { color: theme.sectionHeader }]}>{pins.length}</Text>
          ) : null}
        </Pressable>

        {stopsCollapsed ? null : (
          <ScrollView
            testID="map-pin-list"
            style={styles.listScroll}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
          >
            {pins.length === 0 ? (
              <View style={styles.emptyWrap}>
                <Text testID="map-stops-empty" style={[styles.empty, { color: theme.muted }]}>
                  {emptyMessage ??
                    'No stops yet. New ones show up here even without a map connection.'}
                </Text>
                {onClearFilters ? (
                  <Pressable
                    testID="map-clear-filters"
                    accessibilityRole="button"
                    accessibilityLabel="Show all stops"
                    onPress={onClearFilters}
                    style={({ pressed }) => [
                      styles.clearFiltersButton,
                      { backgroundColor: theme.pill },
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={[styles.clearFiltersText, { color: theme.pillText }]}>
                      Show all stops
                    </Text>
                  </Pressable>
                ) : null}
              </View>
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
                    pin.emphasized && { backgroundColor: theme.subtleAccent },
                    pressed && { backgroundColor: theme.rowHover },
                  ]}
                >
                  <View style={[styles.iconWrap, pin.status === 'skipped' && styles.iconSkipped]}>
                    <MaterialIcons
                      name={pin.icon as MaterialIconName}
                      size={18}
                      color={pin.status === 'skipped' ? Latte.overlay0 : pin.color}
                    />
                  </View>
                  <View style={styles.rowCopy}>
                    <Text
                      testID="map-pin-title"
                      style={[
                        styles.rowTitle,
                        { color: theme.text },
                        pin.emphasized && styles.rowTitleNext,
                        pin.status === 'skipped' && styles.rowTitleSkipped,
                      ]}
                      numberOfLines={1}
                    >
                      {pin.title}
                    </Text>
                    {pin.subtitle ? (
                      <Text style={[styles.rowMeta, { color: theme.muted }]} numberOfLines={1}>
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
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    minHeight: 0,
  },
  rootRow: {
    flexDirection: 'row',
    gap: 18,
  },
  rootColumn: {
    flexDirection: 'column',
    gap: 10,
  },
  mapPane: {
    flex: 1,
    minHeight: 240,
    minWidth: 0,
    position: 'relative',
    borderRadius: 20,
    overflow: 'hidden',
  },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 10,
  },
  chip: {
    position: 'absolute',
    top: 12,
    left: 12,
    backgroundColor: 'rgba(239, 241, 245, 0.94)',
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  chipText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
  bannerStack: {
    position: 'absolute',
    top: 52,
    left: 12,
    right: 68,
    gap: 6,
  },
  offline: {
    backgroundColor: 'rgba(239, 241, 245, 0.95)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  offlineText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
  },
  recenter: {
    position: 'absolute',
    right: 12,
    top: 12,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(239, 241, 245, 0.94)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.72,
  },
  floatingSlot: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
  },
  floatingSlotInnerWeb: {
    width: '100%',
    maxWidth: 400,
    alignSelf: 'flex-start',
  },
  list: {
    minHeight: 0,
  },
  listBelow: {
    maxHeight: 230,
  },
  listBelowCollapsed: {
    flexGrow: 0,
  },
  listSide: {
    width: 280,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  sectionHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  listTitle: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  chevronExpanded: {
    transform: [{ rotate: '0deg' }],
  },
  chevronCollapsed: {
    transform: [{ rotate: '-90deg' }],
  },
  countLabel: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '500',
  },
  listScroll: {
    flex: 1,
  },
  listContent: {
    paddingBottom: 8,
    gap: 2,
  },
  emptyWrap: {
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 4,
    paddingVertical: 8,
  },
  empty: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 19,
  },
  clearFiltersButton: {
    height: 30,
    borderRadius: 15,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearFiltersText: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '600',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 9,
    borderRadius: 10,
  },
  iconWrap: {
    width: 26,
    height: 26,
    borderRadius: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconSkipped: {
    opacity: 0.45,
  },
  rowCopy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  rowTitle: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '500',
  },
  rowTitleNext: {
    fontWeight: '600',
  },
  rowTitleSkipped: {
    color: Latte.overlay1,
    textDecorationLine: 'line-through',
  },
  rowMeta: {
    fontFamily: Fonts.sans,
    fontSize: 12,
  },
});
