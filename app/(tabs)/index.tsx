import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TimelineCard } from '@/components/timeline-card';
import { TimelineDayHeader } from '@/components/timeline-day-header';
import { Latte } from '@/constants/theme';
import { useTripStore } from '@/store/trip-store';
import type { PlacePin } from '@/types/trip';

function getDaysBetween(start: string, end: string): string[] {
  const days: string[] = [];
  const d = new Date(start + 'T00:00:00');
  const endDate = new Date(end + 'T00:00:00');
  while (d <= endDate) {
    days.push(d.toISOString().split('T')[0]);
    d.setDate(d.getDate() + 1);
  }
  return days;
}

export default function TimelineScreen() {
  const { state, loaded } = useTripStore();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { trip, places } = state;

  const sections = useMemo(() => {
    if (!trip?.startDate || !trip?.endDate) return [];
    const days = getDaysBetween(trip.startDate, trip.endDate);
    const grouped: Record<string, PlacePin[]> = {};
    for (const day of days) {
      grouped[day] = [];
    }
    for (const place of places) {
      if (grouped[place.date]) {
        grouped[place.date].push(place);
      }
    }
    // sort within each day
    for (const dayPlaces of Object.values(grouped)) {
      dayPlaces.sort((a, b) => {
        if (a.startTime && b.startTime) return a.startTime.localeCompare(b.startTime);
        return a.sequenceOrder - b.sequenceOrder;
      });
    }
    return days.map((date, i) => ({
      date,
      dayNumber: i + 1,
      places: grouped[date],
    }));
  }, [trip, places]);

  const totalStops = places.length;
  const dayCount = sections.length;

  if (!loaded) return null;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={styles.header}>
        <Text style={styles.flag}>🇮🇹</Text>
        <View style={styles.headerText}>
          <Text style={styles.tripTitle}>{trip.title}</Text>
          <Text style={styles.tripMeta}>
            {trip.destinations.join(' · ')} · {dayCount} days · {totalStops} stop{totalStops !== 1 ? 's' : ''}
          </Text>
        </View>
      </View>

      {/* Timeline */}
      {places.length === 0 ? (
        <View style={styles.emptyState}>
          <MaterialIcons name="flight" size={48} color={Latte.surface1} />
          <Text style={styles.emptyTitle}>Your trip timeline is empty</Text>
          <Text style={styles.emptySubtitle}>
            Tap the + button to add your first stop!
          </Text>
        </View>
      ) : (
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {sections.map((section) => (
            <View key={section.date}>
              <TimelineDayHeader
                date={section.date}
                dayNumber={section.dayNumber}
                placeCount={section.places.length}
              />
              {section.places.map((place, i) => (
                <TimelineCard
                  key={place.id}
                  place={place}
                  isFirst={i === 0}
                  isLast={i === section.places.length - 1}
                  onPress={() => router.push(`/place/${place.id}`)}
                />
              ))}
            </View>
          ))}
          <View style={{ height: 100 }} />
        </ScrollView>
      )}

      {/* FAB */}
      <Pressable
        style={({ pressed }) => [
          styles.fab,
          { bottom: insets.bottom + 16 },
          pressed && styles.fabPressed,
        ]}
        onPress={() => router.push('/modal')}
      >
        <MaterialIcons name="add" size={28} color="#ffffff" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Latte.base,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: Latte.surface0,
    backgroundColor: Latte.mantle,
  },
  flag: {
    fontSize: 32,
  },
  headerText: {
    flex: 1,
  },
  tripTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: Latte.text,
  },
  tripMeta: {
    fontSize: 13,
    color: Latte.subtext0,
    marginTop: 2,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: 4,
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 32,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: Latte.text,
    marginTop: 8,
  },
  emptySubtitle: {
    fontSize: 14,
    color: Latte.overlay0,
    textAlign: 'center',
  },
  fab: {
    position: 'absolute',
    right: 20,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Latte.mauve,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: Latte.mauve,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  fabPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.95 }],
  },
});
