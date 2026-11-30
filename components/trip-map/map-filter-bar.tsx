import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import type { ComponentProps } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Colors, Fonts, Latte } from '@/constants/theme';
import { CATEGORY_CONFIG, type PlaceCategory } from '@/types/trip';
import type { MapDayOption } from '@/utils/map-filters';
import { formatShortDate } from '@/utils/trip-dates';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

export type MapFilterBarProps = {
  dayOptions: readonly MapDayOption[];
  categories: readonly PlaceCategory[];
  selectedDay: string | null;
  selectedCategory: PlaceCategory | null;
  onSelectDay: (date: string | null) => void;
  onSelectCategory: (category: PlaceCategory | null) => void;
};

function dayChipLabel(option: MapDayOption, totalDays: number): string {
  if (option.isToday) {
    return totalDays > 1 ? `Today · Day ${option.dayNumber}` : 'Today';
  }
  return `Day ${option.dayNumber}`;
}

function dayChipAccessibilityLabel(option: MapDayOption): string {
  const prefix = option.isToday ? 'Today, ' : '';
  const stops = `${option.stopCount} ${option.stopCount === 1 ? 'stop' : 'stops'}`;
  return `${prefix}Day ${option.dayNumber}, ${formatShortDate(option.date)}, ${stops}`;
}

/**
 * Compact horizontal filter strips for the Map tab:
 * - Day chips (All days, Day 1, Day 2… with Today highlighted during the trip)
 * - Category chips for categories present in the active trip
 */
export function MapFilterBar({
  dayOptions,
  categories,
  selectedDay,
  selectedCategory,
  onSelectDay,
  onSelectCategory,
}: MapFilterBarProps) {
  const theme = Colors.light;

  if (dayOptions.length === 0 && categories.length === 0) {
    return null;
  }

  return (
    <View testID="map-filter-bar" style={styles.root}>
      {dayOptions.length > 0 ? (
        <ScrollView
          testID="map-day-filters"
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.row}
        >
          {dayOptions.length > 1 ? (
            <Pressable
              testID="map-filter-day-all"
              accessibilityRole="button"
              accessibilityLabel="All days"
              accessibilityState={{ selected: selectedDay === null }}
              onPress={() => onSelectDay(null)}
              style={({ pressed }) => [
                styles.dayChip,
                selectedDay === null
                  ? { backgroundColor: theme.pillActive, borderColor: theme.pillActive }
                  : { backgroundColor: theme.pill, borderColor: 'transparent' },
                pressed && styles.pressed,
              ]}
            >
              <Text
                style={[
                  styles.dayChipText,
                  { color: selectedDay === null ? theme.pillActiveText : theme.pillText },
                ]}
              >
                All days
              </Text>
            </Pressable>
          ) : null}

          {dayOptions.map((option) => {
            const isSelected = selectedDay === option.date;
            const highlightToday = option.isToday && !isSelected;

            return (
              <Pressable
                key={option.date}
                testID={`map-filter-day-${option.dayNumber}`}
                accessibilityRole="button"
                accessibilityLabel={dayChipAccessibilityLabel(option)}
                accessibilityState={{ selected: isSelected }}
                onPress={() => onSelectDay(isSelected ? null : option.date)}
                style={({ pressed }) => [
                  styles.dayChip,
                  isSelected
                    ? { backgroundColor: theme.pillActive, borderColor: theme.pillActive }
                    : highlightToday
                      ? { backgroundColor: theme.subtleAccent, borderColor: Latte.mauve }
                      : { backgroundColor: theme.pill, borderColor: 'transparent' },
                  pressed && styles.pressed,
                ]}
              >
                {option.isToday ? (
                  <View
                    testID="map-filter-today-dot"
                    style={[
                      styles.todayDot,
                      { backgroundColor: isSelected ? theme.pillActiveText : Latte.mauve },
                    ]}
                  />
                ) : null}
                <Text
                  style={[
                    styles.dayChipText,
                    {
                      color: isSelected
                        ? theme.pillActiveText
                        : highlightToday
                          ? Latte.mauve
                          : theme.pillText,
                    },
                  ]}
                >
                  {dayChipLabel(option, dayOptions.length)}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {categories.length > 0 ? (
        <ScrollView
          testID="map-category-filters"
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.row}
        >
          {categories.map((category) => {
            const config = CATEGORY_CONFIG[category];
            const isSelected = selectedCategory === category;

            return (
              <Pressable
                key={category}
                testID={`map-filter-category-${category}`}
                accessibilityRole="button"
                accessibilityLabel={`Filter by ${config.label}`}
                accessibilityState={{ selected: isSelected }}
                onPress={() => onSelectCategory(isSelected ? null : category)}
                style={({ pressed }) => [
                  styles.categoryChip,
                  isSelected
                    ? { backgroundColor: config.color + '20', borderColor: config.color }
                    : { backgroundColor: theme.pill, borderColor: 'transparent' },
                  pressed && styles.pressed,
                ]}
              >
                <MaterialIcons
                  name={config.icon as MaterialIconName}
                  size={14}
                  color={config.color}
                />
                <Text
                  style={[
                    styles.categoryChipText,
                    { color: isSelected ? config.color : theme.pillText },
                    isSelected && styles.categoryChipTextSelected,
                  ]}
                >
                  {config.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    width: '100%',
    gap: 6,
    paddingBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 1,
  },
  dayChip: {
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  dayChipText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    fontWeight: '600',
  },
  todayDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  categoryChip: {
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    paddingHorizontal: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  categoryChipText: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    fontWeight: '500',
  },
  categoryChipTextSelected: {
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.72,
  },
});
