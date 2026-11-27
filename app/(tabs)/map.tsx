import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TripMap } from '@/components/trip-map/trip-map';
import { Fonts, Latte } from '@/constants/theme';
import { useTripStore } from '@/store/trip-store';
import { CATEGORY_CONFIG, type PlaceCategory, type PlacePin } from '@/types/trip';
import {
  pinsFromPlaces,
  regionForDestinations,
  regionLabel,
  type PinAppearance,
} from '@/utils/map-viewport';
import { findNextStop } from '@/utils/next-stop';
import { todayIsoDate } from '@/utils/trip-dates';

const isWeb = Platform.OS === 'web';

function pinAppearance(category: string): PinAppearance {
  if (category in CATEGORY_CONFIG) {
    const config = CATEGORY_CONFIG[category as PlaceCategory];
    return { color: config.color, icon: config.icon };
  }
  return { color: Latte.mauve, icon: 'place' };
}

function NextStopBanner({ place }: { place: PlacePin }) {
  const router = useRouter();
  const when = [place.startTime, place.city].filter(Boolean).join(' · ');

  return (
    <Pressable
      testID="map-next-stop"
      accessibilityRole="button"
      accessibilityLabel={`Up next: ${place.title}`}
      onPress={() => router.push(`/place/${place.id}`)}
      style={({ pressed }) => [styles.nextCard, pressed && styles.nextCardPressed]}
    >
      <View style={styles.nextIcon}>
        <MaterialIcons name="near-me" size={18} color={Latte.mauve} />
      </View>
      <View style={styles.nextCopy}>
        <Text style={styles.nextKicker}>Up next</Text>
        <Text style={styles.nextTitle} numberOfLines={1}>
          {place.title}
        </Text>
        {when ? <Text style={styles.nextMeta}>{when}</Text> : null}
      </View>
      <MaterialIcons name="chevron-right" size={22} color={Latte.overlay1} />
    </Pressable>
  );
}

export default function MapScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { state } = useTripStore();
  const activeTrip = state.trips.find((trip) => trip.id === state.activeTripId);
  const destinations = activeTrip?.destinations;

  const places = useMemo(
    () => state.places.filter((place) => place.tripId === state.activeTripId),
    [state.places, state.activeTripId],
  );
  const nextStop = findNextStop(places, todayIsoDate());
  const region = useMemo(() => regionForDestinations(destinations ?? []), [destinations]);
  const label = useMemo(() => regionLabel(destinations ?? []), [destinations]);
  const pins = useMemo(
    () =>
      pinsFromPlaces(places, pinAppearance).map((pin) => ({
        ...pin,
        emphasized: pin.id === nextStop?.id,
      })),
    [nextStop?.id, places],
  );

  return (
    <View
      style={[
        styles.screen,
        isWeb && styles.screenWeb,
        { paddingTop: isWeb ? 28 : insets.top + 8 },
      ]}
    >
      {isWeb ? (
        <View style={styles.webHeader}>
          <Text style={styles.webTitle}>Map</Text>
          <Text style={styles.webSubtitle}>Pins for Rome, Naples, and the stops in between</Text>
        </View>
      ) : null}
      {nextStop ? <NextStopBanner place={nextStop} /> : null}
      <View style={styles.mapSlot}>
        <TripMap
          pins={pins}
          region={region}
          regionLabel={label}
          onPinPress={(pin) => router.push(`/place/${pin.id}`)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Latte.base,
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 12,
  },
  screenWeb: {
    paddingHorizontal: 40,
    paddingBottom: 28,
    backgroundColor: 'transparent',
  },
  webHeader: {
    gap: 6,
  },
  webTitle: {
    fontFamily: Fonts.serif,
    fontSize: 44,
    fontWeight: '700',
    letterSpacing: -0.8,
    color: Latte.text,
  },
  webSubtitle: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    color: Latte.subtext0,
  },
  mapSlot: {
    flex: 1,
    minHeight: 0,
  },
  nextCard: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: Latte.mauve,
    backgroundColor: Latte.mauve + '10',
  },
  nextCardPressed: {
    opacity: 0.88,
  },
  nextIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Latte.white,
  },
  nextCopy: {
    flex: 1,
    gap: 1,
  },
  nextKicker: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: Latte.mauve,
  },
  nextTitle: {
    fontFamily: Fonts.sans,
    fontSize: 16,
    fontWeight: '700',
    color: Latte.text,
  },
  nextMeta: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Latte.subtext0,
  },
});
