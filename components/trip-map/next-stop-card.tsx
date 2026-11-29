import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CategoryBadge } from '@/components/category-badge';
import { Fonts, Latte } from '@/constants/theme';
import { CATEGORY_CONFIG, type PlacePin } from '@/types/trip';
import type { NextStopCardState } from '@/utils/map-camera';
import type { MapRegion } from '@/utils/map-viewport';
import { formatShortDate } from '@/utils/trip-dates';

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
 * Floating next-stop card over the map canvas.
 * Tapping the body centers the map on the stop; the Details button opens the
 * place screen without fighting the focus gesture.
 */
export function NextStopCard({ state, today, onCenter, onOpenDetails }: NextStopCardProps) {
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
        style={[styles.card, styles.doneCard]}
      >
        <View style={[styles.accentBar, { backgroundColor: Latte.green }]} />
        <View style={styles.doneContent}>
          <View style={styles.doneIcon}>
            <MaterialIcons name="check-circle" size={20} color={Latte.green} />
          </View>
          <View style={styles.doneCopy}>
            <Text style={styles.doneTitle}>All stops wrapped up</Text>
            {state.summary ? <Text style={styles.metaText}>{state.summary}</Text> : null}
          </View>
        </View>
      </View>
    );
  }

  const { place, canCenter, focusRegion } = state;
  const categoryColor = CATEGORY_CONFIG[place.category]?.color ?? Latte.mauve;
  const meta = formatStopMeta(place, today);

  return (
    <View testID="map-next-stop" style={styles.card}>
      <View style={[styles.accentBar, { backgroundColor: categoryColor }]} />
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
          style={({ pressed }) => [styles.body, pressed && canCenter && styles.bodyPressed]}
        >
          <View style={styles.badges}>
            <View style={styles.kickerPill}>
              <MaterialIcons name="near-me" size={12} color={Latte.mauve} />
              <Text style={styles.kickerText}>Up next</Text>
            </View>
            <CategoryBadge category={place.category} size="sm" />
          </View>

          <Text testID="map-next-stop-title" style={styles.title} numberOfLines={1}>
            {place.title}
          </Text>

          <View style={styles.metaRow}>
            {meta ? (
              <Text testID="map-next-stop-meta" style={styles.metaText} numberOfLines={1}>
                {meta}
              </Text>
            ) : null}
            {!canCenter ? (
              <View testID="map-next-stop-no-coords" style={styles.noCoordsBadge}>
                <MaterialIcons name="location-off" size={12} color={Latte.overlay1} />
                <Text style={styles.noCoordsText}>No pin</Text>
              </View>
            ) : null}
          </View>
        </Pressable>

        <Pressable
          testID="map-next-stop-details"
          accessibilityRole="button"
          accessibilityLabel={`Open details for ${place.title}`}
          onPress={() => onOpenDetails(place)}
          style={({ pressed }) => [styles.detailsButton, pressed && styles.detailsButtonPressed]}
        >
          <Text style={styles.detailsLabel}>Details</Text>
          <MaterialIcons name="chevron-right" size={18} color={Latte.mauve} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: Latte.mauve + '55',
    backgroundColor: Latte.white,
    overflow: 'hidden',
    shadowColor: Latte.text,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 5,
  },
  doneCard: {
    borderColor: Latte.green + '55',
  },
  accentBar: {
    width: 4,
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 10,
    gap: 10,
  },
  body: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  bodyPressed: {
    opacity: 0.78,
  },
  badges: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  kickerPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: Latte.mauve + '18',
  },
  kickerText: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '700',
    color: Latte.mauve,
  },
  title: {
    fontFamily: Fonts.sans,
    fontSize: 16,
    fontWeight: '700',
    color: Latte.text,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  metaText: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '500',
    color: Latte.subtext0,
    fontVariant: ['tabular-nums'],
  },
  noCoordsBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
    backgroundColor: Latte.mantle,
  },
  noCoordsText: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '600',
    color: Latte.overlay1,
  },
  detailsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    minHeight: 40,
    paddingLeft: 12,
    paddingRight: 8,
    borderRadius: 12,
    backgroundColor: Latte.mauve + '14',
  },
  detailsButtonPressed: {
    opacity: 0.78,
  },
  detailsLabel: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '700',
    color: Latte.mauve,
  },
  doneContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  doneIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Latte.green + '18',
  },
  doneCopy: {
    flex: 1,
    gap: 2,
  },
  doneTitle: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    fontWeight: '700',
    color: Latte.text,
  },
});
