import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Fonts } from '@/constants/theme';

export interface TimelineDayHeaderProps {
  date: string; // YYYY-MM-DD
  dayNumber: number;
  placeCount: number;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

export function TimelineDayHeader({
  date,
  dayNumber,
  placeCount,
  collapsed = false,
  onToggleCollapse,
}: TimelineDayHeaderProps) {
  const theme = Colors.light;
  const d = new Date(date + 'T00:00:00');
  const weekday = d.toLocaleDateString('en-US', { weekday: 'long' });
  const monthDay = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  return (
    <View style={styles.wrapper}>
      <Pressable
        testID={`timeline-day-header-${dayNumber}`}
        accessibilityRole="button"
        accessibilityLabel={`Day ${dayNumber}, ${weekday}, ${monthDay}`}
        accessibilityState={{ expanded: !collapsed }}
        aria-expanded={!collapsed}
        onPress={onToggleCollapse}
        style={({ pressed }) => [styles.trigger, pressed && styles.triggerPressed]}
      >
        <View style={styles.titleGroup}>
          <Text style={[styles.dayLabel, { color: theme.sectionHeader }]}>Day {dayNumber}</Text>
          <Text style={[styles.separator, { color: theme.sectionHeader }]}>·</Text>
          <Text style={[styles.dateLabel, { color: theme.sectionHeader }]}>
            {weekday}, {monthDay}
          </Text>
          <View
            style={[
              styles.chevronWrap,
              collapsed ? styles.chevronCollapsed : styles.chevronExpanded,
            ]}
          >
            <MaterialIcons name="keyboard-arrow-down" size={18} color={theme.sectionHeader} />
          </View>
        </View>

        {collapsed && placeCount > 0 ? (
          <Text style={[styles.countLabel, { color: theme.sectionHeader }]}>
            {placeCount} {placeCount === 1 ? 'stop' : 'stops'}
          </Text>
        ) : null}
      </Pressable>

      {!collapsed && placeCount === 0 ? (
        <Text style={[styles.emptyHint, { color: theme.sectionHeader }]}>No stops planned yet</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingTop: 18,
    paddingBottom: 6,
  },
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
    gap: 8,
  },
  triggerPressed: {
    opacity: 0.65,
  },
  titleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 1,
  },
  dayLabel: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  separator: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    opacity: 0.7,
  },
  dateLabel: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '500',
  },
  chevronWrap: {
    marginLeft: 1,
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
  emptyHint: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    paddingTop: 8,
    paddingBottom: 4,
    opacity: 0.8,
  },
});
