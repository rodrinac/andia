import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { PlaceStatusActions } from '@/components/place-status-actions';
import { Colors, Fonts, Latte } from '@/constants/theme';
import { CATEGORY_CONFIG, type PlacePin, type PlaceStatus } from '@/types/trip';
import type { MoveBlock } from '@/utils/stop-order';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

/** Move controls shown while the timeline is in reorder mode. */
export type TimelineCardReorder = {
  upBlock: MoveBlock | null;
  downBlock: MoveBlock | null;
  onMoveUp: () => void;
  onMoveDown: () => void;
};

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
  isNext,
  onPress,
  onStatusChange,
  reorder,
}: TimelineCardProps) {
  const theme = Colors.light;
  const category = CATEGORY_CONFIG[place.category];
  const categoryColor = category?.color ?? DEFAULT_CATEGORY_COLOR;
  const categoryIcon = (category?.icon ?? 'place') as MaterialIconName;
  const categoryLabel = category?.label ?? place.category;
  const isVisited = place.status === 'visited';
  const isSkipped = place.status === 'skipped';
  const pinnedByTime = reorder?.upBlock === 'time' || reorder?.downBlock === 'time';

  const metaParts: string[] = [];
  if (place.startTime) metaParts.push(place.startTime);
  metaParts.push(categoryLabel);
  if (place.city) metaParts.push(place.city);
  if (place.reservationInfo) metaParts.push('Ticket');
  const metaLine = metaParts.join(' · ');

  return (
    <View
      testID="timeline-stop"
      style={[
        styles.row,
        isNext && { backgroundColor: theme.subtleAccent },
        isSkipped && styles.rowSkipped,
      ]}
    >
      <Pressable
        testID="timeline-place"
        accessibilityRole="button"
        accessibilityLabel={isNext ? `Up next: ${place.title}` : place.title}
        style={({ pressed }) => [
          styles.main,
          pressed && !reorder && { backgroundColor: theme.rowHover },
        ]}
        onPress={onPress}
        disabled={Boolean(reorder)}
      >
        <View
          style={[
            styles.iconWrap,
            isSkipped && styles.iconSkipped,
            isVisited && styles.iconVisited,
          ]}
        >
          <MaterialIcons
            name={categoryIcon}
            size={20}
            color={isSkipped ? Latte.overlay0 : categoryColor}
          />
        </View>

        <View style={styles.copy}>
          <View style={styles.titleLine}>
            <Text
              testID="timeline-place-title"
              style={[
                styles.title,
                { color: theme.text },
                isNext && styles.titleNext,
                isVisited && styles.titleVisited,
                isSkipped && styles.titleSkipped,
              ]}
              numberOfLines={1}
            >
              {place.title}
            </Text>

            {isNext ? (
              <View testID="next-stop-badge" style={styles.nextBadge}>
                <Text style={styles.nextBadgeText}>Up next</Text>
              </View>
            ) : null}

            {place.status !== 'planned' ? (
              <View
                testID="place-status"
                style={[styles.statusChip, isVisited ? styles.statusVisited : styles.statusSkipped]}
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
            style={[styles.meta, { color: theme.muted }, isSkipped && styles.metaSkipped]}
            numberOfLines={1}
          >
            {metaLine}
          </Text>

          {place.notes ? (
            <Text
              style={[
                styles.notes,
                { color: theme.sectionHeader },
                isSkipped && styles.metaSkipped,
              ]}
              numberOfLines={1}
            >
              {place.notes}
            </Text>
          ) : null}

          {reorder && pinnedByTime ? (
            <View testID="reorder-time-hint" style={styles.timeHint}>
              <MaterialIcons name="schedule" size={12} color={theme.sectionHeader} />
              <Text style={[styles.timeHintText, { color: theme.sectionHeader }]}>
                Ordered by start time
              </Text>
            </View>
          ) : null}
        </View>
      </Pressable>

      {reorder ? (
        <View style={styles.moveRow}>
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
  const theme = Colors.light;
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
        { backgroundColor: disabled ? theme.canvasMuted : theme.pill },
        pressed && !disabled && styles.moveButtonPressed,
      ]}
      onPress={onPress}
    >
      <MaterialIcons
        name={direction === 'up' ? 'keyboard-arrow-up' : 'keyboard-arrow-down'}
        size={20}
        color={disabled ? Latte.surface2 : theme.text}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    marginHorizontal: -8,
    paddingHorizontal: 8,
  },
  rowSkipped: {
    opacity: 0.72,
  },
  main: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 4,
    borderRadius: 10,
  },
  iconWrap: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconVisited: {
    opacity: 0.75,
  },
  iconSkipped: {
    opacity: 0.5,
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    flexShrink: 1,
    fontFamily: Fonts.sans,
    fontSize: 16,
    fontWeight: '500',
    lineHeight: 22,
  },
  titleNext: {
    fontWeight: '600',
  },
  titleVisited: {
    opacity: 0.78,
  },
  titleSkipped: {
    color: Latte.overlay1,
    textDecorationLine: 'line-through',
  },
  nextBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: Latte.mauve + '1c',
  },
  nextBadgeText: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '600',
    color: Latte.mauve,
  },
  statusChip: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
  },
  statusVisited: {
    backgroundColor: Latte.green + '1e',
  },
  statusSkipped: {
    backgroundColor: Latte.surface0,
  },
  statusText: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '600',
  },
  statusTextVisited: {
    color: Latte.green,
  },
  statusTextSkipped: {
    color: Latte.overlay1,
  },
  meta: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  metaSkipped: {
    color: Latte.overlay1,
  },
  notes: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    lineHeight: 17,
  },
  timeHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  timeHintText: {
    fontFamily: Fonts.sans,
    fontSize: 11,
  },
  actions: {
    marginLeft: 8,
  },
  moveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: 8,
  },
  moveButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moveButtonPressed: {
    opacity: 0.7,
  },
});
