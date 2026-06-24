import { Latte } from '@/constants/theme';
import { StyleSheet, Text, View } from 'react-native';

export interface TimelineDayHeaderProps {
  date: string; // YYYY-MM-DD
  dayNumber: number;
  placeCount: number;
}

export function TimelineDayHeader({ date, dayNumber, placeCount }: TimelineDayHeaderProps) {
  const d = new Date(date + 'T00:00:00');
  const weekday = d.toLocaleDateString('en-US', { weekday: 'long' });
  const monthDay = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

  return (
    <View style={styles.container}>
      <View style={styles.line} />
      <View style={styles.content}>
        <Text style={styles.dayLabel}>Day {dayNumber}</Text>
        <Text style={styles.dateLabel}>
          {weekday}, {monthDay}
        </Text>
        {placeCount === 0 && (
          <Text style={styles.emptyHint}>No stops planned yet</Text>
        )}
      </View>
      <View style={styles.line} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 20,
    gap: 12,
  },
  line: {
    flex: 1,
    height: 1,
    backgroundColor: Latte.surface1,
  },
  content: {
    alignItems: 'center',
  },
  dayLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: Latte.mauve,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  dateLabel: {
    fontSize: 15,
    fontWeight: '500',
    color: Latte.text,
    marginTop: 2,
  },
  emptyHint: {
    fontSize: 12,
    color: Latte.overlay0,
    marginTop: 4,
    fontStyle: 'italic',
  },
});
