import { useRouter } from 'expo-router';
import { useMemo, useRef } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { NextStopCard } from '@/components/trip-map/next-stop-card';
import { TripMap } from '@/components/trip-map/trip-map';
import type { TripMapHandle } from '@/components/trip-map/types';
import { Colors, Latte, Layout } from '@/constants/theme';
import { useTripStore } from '@/store/trip-store';
import { CATEGORY_CONFIG, type PlaceCategory } from '@/types/trip';
import { nextStopCardState, recenterTarget } from '@/utils/map-camera';
import {
  pinsFromPlaces,
  regionForDestinations,
  regionLabel,
  type PinAppearance,
} from '@/utils/map-viewport';
import { todayIsoDate } from '@/utils/trip-dates';

const isWeb = Platform.OS === 'web';

function pinAppearance(category: string): PinAppearance {
  if (category in CATEGORY_CONFIG) {
    const config = CATEGORY_CONFIG[category as PlaceCategory];
    return { color: config.color, icon: config.icon };
  }
  return { color: Latte.mauve, icon: 'place' };
}

export default function MapScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isDesktop = width >= Layout.desktopBreakpoint;
  const theme = Colors.light;
  const mapRef = useRef<TripMapHandle | null>(null);
  const { state } = useTripStore();
  const activeTrip = state.trips.find((trip) => trip.id === state.activeTripId);
  const destinations = activeTrip?.destinations;
  const today = todayIsoDate();

  const places = useMemo(
    () => state.places.filter((place) => place.tripId === state.activeTripId),
    [state.places, state.activeTripId],
  );
  const cardState = useMemo(() => nextStopCardState(places, today), [places, today]);
  const nextStop = cardState.kind === 'next' ? cardState.place : null;
  const region = useMemo(() => regionForDestinations(destinations ?? []), [destinations]);
  const recenter = useMemo(
    () =>
      recenterTarget({
        places,
        destinations: destinations ?? [],
        nextStop,
        today,
      }),
    [destinations, nextStop, places, today],
  );
  const label = useMemo(() => regionLabel(destinations ?? []), [destinations]);
  const pins = useMemo(
    () =>
      pinsFromPlaces(places, pinAppearance).map((pin) => ({
        ...pin,
        emphasized: pin.id === nextStop?.id,
      })),
    [nextStop?.id, places],
  );

  const floatingCard =
    cardState.kind === 'next' || cardState.kind === 'all-done' ? (
      <NextStopCard
        state={cardState}
        today={today}
        onCenter={(target) => mapRef.current?.focusRegion(target)}
        onOpenDetails={(place) => router.push(`/place/${place.id}`)}
      />
    ) : null;

  const bottomPadding = isWeb ? (isDesktop ? 24 : 16) : Math.max(insets.bottom, 12);

  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: theme.canvas, paddingBottom: bottomPadding },
        isDesktop && styles.screenDesktop,
      ]}
    >
      <View style={[styles.mapSlot, isDesktop && styles.mapSlotDesktop]}>
        <TripMap
          ref={mapRef}
          pins={pins}
          region={region}
          recenterRegion={recenter.region}
          recenterLabel={recenter.accessibilityLabel}
          regionLabel={label}
          floatingCard={floatingCard}
          onPinPress={(pin) => router.push(`/place/${pin.id}`)}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 4,
    alignItems: 'center',
  },
  screenDesktop: {
    paddingHorizontal: 28,
    paddingTop: 8,
  },
  mapSlot: {
    flex: 1,
    width: '100%',
    minHeight: 0,
  },
  mapSlotDesktop: {
    maxWidth: Layout.maxContentWidth - 24,
  },
});
