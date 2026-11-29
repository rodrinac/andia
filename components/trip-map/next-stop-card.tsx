import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Fonts, Latte } from '@/constants/theme';
import { CATEGORY_CONFIG, type PlacePin } from '@/types/trip';
import type { NextStopCardState } from '@/utils/map-camera';
import type { MapRegion } from '@/utils/map-viewport';
import { formatShortDate } from '@/utils/trip-dates';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

interface NextStopCardProps {
  state: NextStopCardState;
  today: string;
  onCenter: (region: MapRegion) => void;
  onOpenDetails: (place: PlacePin) => void;
}

function formatStopMeta(place: PlacePin, today: string): string {
  const parts: string[] = [];
  if (place.date !== today) {
    parts.push(formatShortDate(place.date));
  }
  if (place.startTime) {
    parts.push(place.startTime);
  } else if (place.date === today) {
    parts.push('Today');
  }
  if (place.city) {
    parts.push(place.city);
  }
  return parts.join(' · ');
}

/**
 * Floating next-stop surface over the map canvas.
 * Tapping the body centers the map on the stop; the Details pill opens the
 * place screen without fighting the focus gesture.
 */
export function NextStopCard({ state, today, onCenter, onOpenDetails }: NextStopCardProps) {
  const theme = Colors.light;

  if (state.kind === 'empty' || state.kind === 'none-upcoming') {
    return null;
  }

  if (state.kind === 'all-done') {
    return (
      <View
        testID="map-all-done"
        accessible
        accessibilityRole="text"
        accessibilityLabel={`All stops wrapped up. ${state.summary}`}
        style={[styles.card, { borderColor: theme.pill }]}
      >
        <View style={styles.doneContent}>
          <View style={styles.doneIcon}>
            <MaterialIcons name="check-circle" size={19} color={Latte.green} />
          </View>
          <View style={styles.doneCopy}>
            <Text style={[styles.doneTitle, { color: theme.text }]}>All stops wrapped up</Text>
            {state.summary ? (
              <Text style={[styles.metaText, { color: theme.muted }]}>{state.summary}</Text>
            ) : null}
          </View>
        </View>
      </View>
    );
  }

  const { place, canCenter, focusRegion } = state;
  const category = CATEGORY_CONFIG[place.category];
  const categoryColor = category?.color ?? Latte.mauve;
  const categoryIcon = (category?.icon ?? 'place') as MaterialIconName;
  const categoryLabel = category?.label ?? place.category;
  const meta = formatStopMeta(place, today);
  const subtitle = [meta, categoryLabel].filter(Boolean).join(' · ');

  return (
    <View testID="map-next-stop" style={[styles.card, { borderColor: theme.pill }]}>
      <View style={styles.row}>
        <Pressable
          testID="map-next-stop-focus"
          accessibilityRole="button"
          accessibilityState={{ disabled: !canCenter }}
          accessibilityLabel={
            canCenter
              ? `Up next: ${place.title}. Tap to center map`
              : `Up next: ${place.title}. No map coordinates yet`
          }
          accessibilityHint={canCenter ? 'Centers the map on this stop' : undefined}
          disabled={!canCenter}
          onPress={() => {
            if (focusRegion) onCenter(focusRegion);
          }}
          style={({ pressed }) => [styles.body, pressed && canCenter && styles.pressed]}
        >
          <View style={styles.iconWrap}>
            <MaterialIcons name={categoryIcon} size={20} color={categoryColor} />
          </View>

          <View style={styles.copy}>
            <View style={styles.kickerRow}>
              <Text style={styles.kickerText}>Up next</Text>
              {!canCenter ? (
                <View testID="map-next-stop-no-coords" style={styles.noCoordsBadge}>
                  <MaterialIcons name="location-off" size={11} color={theme.sectionHeader} />
                  <Text style={[styles.noCoordsText, { color: theme.sectionHeader }]}>No pin</Text>
                </View>
              ) : null}
            </View>

            <Text
              testID="map-next-stop-title"
              style={[styles.title, { color: theme.text }]}
              numberOfLines={1}
            >
              {place.title}
            </Text>

            {subtitle ? (
              <Text
                testID="map-next-stop-meta"
                style={[styles.metaText, { color: theme.muted }]}
                numberOfLines={1}
              >
                {subtitle}
              </Text>
            ) : null}
          </View>
        </Pressable>

        <Pressable
          testID="map-next-stop-details"
          accessibilityRole="button"
          accessibilityLabel={`Open details for ${place.title}`}
          onPress={() => onOpenDetails(place)}
          style={({ pressed }) => [
            styles.detailsButton,
            { backgroundColor: theme.pill },
            pressed && styles.pressed,
          ]}
        >
          <Text style={[styles.detailsLabel, { color: theme.pillText }]}>Details</Text>
          <MaterialIcons name="chevron-right" size={17} color={theme.pillIcon} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderWidth: 1,
    backgroundColor: 'rgba(239, 241, 245, 0.96)',
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    gap: 10,
  },
  body: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pressed: {
    opacity: 0.72,
  },
  iconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: Latte.mantle,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  kickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  kickerText: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '600',
    color: Latte.mauve,
  },
  title: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '600',
  },
  metaText: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  noCoordsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    backgroundColor: Latte.surface0,
  },
  noCoordsText: {
    fontFamily: Fonts.sans,
    fontSize: 10,
    fontWeight: '600',
  },
  detailsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
    height: 36,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: 18,
  },
  detailsLabel: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
  doneContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  doneIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Latte.green + '1e',
  },
  doneCopy: {
    flex: 1,
    gap: 1,
  },
  doneTitle: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    fontWeight: '600',
  },
});
