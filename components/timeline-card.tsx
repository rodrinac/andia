import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PlaceStatusActions } from '@/components/place-status-actions';
import { CategoryBadge } from '@/components/category-badge';
import { Colors, Latte } from '@/constants/theme';
import { CATEGORY_CONFIG, type PlacePin, type PlaceStatus } from '@/types/trip';
import type { MoveBlock } from '@/utils/stop-order';

/** Move controls shown while the timeline is in reorder mode. */
export interface TimelineCardReorder {
  upBlock: MoveBlock | null;
  downBlock: MoveBlock | null;
  onMoveUp: () => void;
  onMoveDown: () => void;
}

interface TimelineCardProps {
  place: PlacePin;
  isFirst: boolean;
  isLast: boolean;
  isNext: boolean;
  onPress: () => void;
  onStatusChange: (status: PlaceStatus) => void;
  reorder?: TimelineCardReorder;
}

const DEFAULT_CATEGORY_COLOR = Latte.overlay1;

export function TimelineCard({
  place,
  isFirst,
  isLast,
  isNext,
  onPress,
  onStatusChange,
  reorder,
}: TimelineCardProps) {
  const themeColors = Colors.light;
  const categoryColor = CATEGORY_CONFIG[place.category]?.color ?? DEFAULT_CATEGORY_COLOR;
  const cardBackgroundColor = themeColors.card;
  const cardShadowColor = Latte.overlay2;
  const isVisited = place.status === 'visited';
  const isSkipped = place.status === 'skipped';
  const pinnedByTime = reorder?.upBlock === 'time' || reorder?.downBlock === 'time';

  return (
    <View testID="timeline-stop" style={styles.row}>
      {/* Timeline rail */}
      <View style={styles.rail}>
        {!isFirst && <View style={styles.lineTop} />}
        <View
          style={[
            styles.dot,
            { backgroundColor: categoryColor, borderColor: cardBackgroundColor },
            isVisited && styles.dotVisited,
            isSkipped && styles.dotSkipped,
            isNext && styles.dotNext,
          ]}
        />
        {!isLast && <View style={styles.lineBottom} />}
      </View>

      {/* Card. Status chips sit outside the opener so one tap does not navigate. */}
      <View
        style={[
          styles.card,
          { backgroundColor: cardBackgroundColor, shadowColor: cardShadowColor },
          isVisited && styles.cardVisited,
          isSkipped && styles.cardSkipped,
          isNext && styles.cardNext,
        ]}
      >
        <View style={[styles.categoryBar, { backgroundColor: categoryColor }]} />

        <View style={styles.cardMain}>
          <Pressable
            testID="timeline-place"
            accessibilityRole="button"
            accessibilityLabel={isNext ? `Up next: ${place.title}` : place.title}
            style={({ pressed }) => [styles.cardBody, pressed && styles.cardPressed]}
            onPress={onPress}
            disabled={Boolean(reorder)}
          >
            <View style={styles.cardHeader}>
              {place.startTime ? <Text style={styles.time}>{place.startTime}</Text> : null}
              <CategoryBadge category={place.category} />
              {isNext ? (
                <View testID="next-stop-badge" style={styles.nextBadge}>
                  <MaterialIcons name="near-me" size={12} color={Latte.mauve} />
                  <Text style={styles.nextBadgeText}>Up next</Text>
                </View>
              ) : null}
              {place.status !== 'planned' ? (
                <View
                  testID="place-status"
                  style={[
                    styles.statusChip,
                    isVisited ? styles.statusVisited : styles.statusSkipped,
                  ]}
                >
                  <Text
                    style={[
                      styles.statusText,
                      isVisited ? styles.statusTextVisited : styles.statusTextSkipped,
                    ]}
                  >
                    {isVisited ? 'Visited' : 'Skipped'}
                  </Text>
                </View>
              ) : null}
            </View>

            <Text
              testID="timeline-place-title"
              style={[styles.title, isSkipped && styles.titleSkipped]}
              numberOfLines={1}
            >
              {place.title}
            </Text>

            {place.notes ? (
              <Text style={[styles.notes, isSkipped && styles.notesSkipped]} numberOfLines={2}>
                {place.notes}
              </Text>
            ) : null}

            {place.reservationInfo || place.city ? (
              <View style={styles.meta}>
                {place.reservationInfo ? (
                  <View style={styles.metaItem}>
                    <MaterialIcons name="confirmation-number" size={12} color={Latte.teal} />
                    <Text style={styles.metaText}>Ticket / Reservation</Text>
                  </View>
                ) : null}
                {place.city ? (
                  <View style={styles.metaItem}>
                    <MaterialIcons name="place" size={12} color={Latte.overlay1} />
                    <Text style={styles.metaText}>{place.city}</Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </Pressable>

          {reorder ? (
            pinnedByTime ? (
              <View testID="reorder-time-hint" style={[styles.actions, styles.timeHint]}>
                <MaterialIcons name="schedule" size={13} color={Latte.overlay1} />
                <Text style={styles.timeHintText}>Ordered by start time</Text>
              </View>
            ) : null
          ) : (
            <View style={styles.actions}>
              <PlaceStatusActions
                compact
                status={place.status}
                placeTitle={place.title}
                onChange={onStatusChange}
              />
            </View>
          )}
        </View>

        {reorder ? (
          <View style={styles.moveColumn}>
            <MoveButton
              direction="up"
              placeTitle={place.title}
              disabled={reorder.upBlock !== null}
              onPress={reorder.onMoveUp}
            />
            <MoveButton
              direction="down"
              placeTitle={place.title}
              disabled={reorder.downBlock !== null}
              onPress={reorder.onMoveDown}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function MoveButton({
  direction,
  placeTitle,
  disabled,
  onPress,
}: {
  direction: 'up' | 'down';
  placeTitle: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={direction === 'up' ? 'move-stop-up' : 'move-stop-down'}
      accessibilityRole="button"
      accessibilityLabel={`Move ${placeTitle} ${direction === 'up' ? 'earlier' : 'later'}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={4}
      style={({ pressed }) => [
        styles.moveButton,
        disabled && styles.moveButtonDisabled,
        pressed && styles.moveButtonPressed,
      ]}
      onPress={onPress}
    >
      <MaterialIcons
        name={direction === 'up' ? 'keyboard-arrow-up' : 'keyboard-arrow-down'}
        size={22}
        color={disabled ? Latte.surface2 : Latte.mauve}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    paddingRight: 20,
    paddingLeft: 20,
  },
  rail: {
    width: 28,
    alignItems: 'center',
    marginRight: 12,
  },
  lineTop: {
    width: 2,
    flex: 1,
    backgroundColor: Latte.surface1,
  },
  lineBottom: {
    width: 2,
    flex: 1,
    backgroundColor: Latte.surface1,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  dotVisited: {
    backgroundColor: Latte.green,
    borderColor: Latte.green + '55',
  },
  dotSkipped: {
    backgroundColor: Latte.overlay0,
    borderColor: Latte.surface0,
  },
  dotNext: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 3,
    borderColor: Latte.mauve,
  },
  card: {
    flex: 1,
    flexDirection: 'row',
    borderRadius: 14,
    marginBottom: 10,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  cardVisited: {
    backgroundColor: Latte.green + '14',
  },
  cardSkipped: {
    backgroundColor: Latte.crust,
  },
  cardNext: {
    backgroundColor: Latte.mauve + '10',
    borderColor: Latte.mauve,
    shadowOpacity: 0.14,
    shadowRadius: 8,
  },
  categoryBar: {
    width: 4,
  },
  cardMain: {
    flex: 1,
  },
  cardPressed: {
    opacity: 0.92,
  },
  cardBody: {
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 8,
    gap: 6,
  },
  actions: {
    paddingHorizontal: 12,
    paddingBottom: 12,
  },
  timeHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  timeHintText: {
    fontSize: 12,
    color: Latte.overlay1,
  },
  moveColumn: {
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderLeftWidth: 1,
    borderLeftColor: Latte.surface0,
  },
  moveButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Latte.mauve + '14',
  },
  moveButtonDisabled: {
    backgroundColor: Latte.surface0 + '80',
  },
  moveButtonPressed: {
    opacity: 0.7,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  time: {
    fontSize: 13,
    fontWeight: '600',
    color: Latte.subtext0,
    fontVariant: ['tabular-nums'],
  },
  nextBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: Latte.mauve + '18',
  },
  nextBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: Latte.mauve,
  },
  statusChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  statusVisited: {
    backgroundColor: Latte.green + '22',
  },
  statusSkipped: {
    backgroundColor: Latte.surface0,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  statusTextVisited: {
    color: Latte.green,
  },
  statusTextSkipped: {
    color: Latte.overlay1,
  },
  title: {
    fontSize: 16,
    fontWeight: '600',
    color: Latte.text,
  },
  titleSkipped: {
    color: Latte.overlay1,
    textDecorationLine: 'line-through',
  },
  notes: {
    fontSize: 13,
    color: Latte.subtext0,
    lineHeight: 18,
  },
  notesSkipped: {
    color: Latte.overlay1,
  },
  meta: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 2,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  metaText: {
    fontSize: 11,
    color: Latte.overlay1,
    fontWeight: '500',
  },
});
