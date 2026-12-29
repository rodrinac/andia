import { useRouter } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MapFilterBar } from '@/components/trip-map/map-filter-bar';
import { NextStopCard } from '@/components/trip-map/next-stop-card';
import { TripMap } from '@/components/trip-map/trip-map';
import type { TripMapHandle } from '@/components/trip-map/types';
import { Colors, Latte, Layout } from '@/constants/theme';
import { useTripStore } from '@/store/trip-store';
import { CATEGORY_CONFIG, type PlaceCategory } from '@/types/trip';
import { nextStopCardState, recenterTarget } from '@/utils/map-camera';
import {
  availableMapCategories,
  buildMapDayOptions,
  defaultSelectedDay,
  filterPlacesForMap,
  regionForFilteredPlaces,
} from '@/utils/map-filters';
import {
  pinsFromPlaces,
  regionLabel,
  resolveDestinationsViewport,
  type PinAppearance,
} from '@/utils/map-viewport';
import { todayIsoDate } from '@/utils/trip-dates';

const isWeb = Platform.OS === 'web';

type FilterSelection = {
  tripId: string | null;
  /** `'auto'` selects today by default during a multi-day trip; `null` shows all days. */
  day: string | null | 'auto';
  category: PlaceCategory | null;
};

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
  const centers = activeTrip?.destinationCenters;
  const today = todayIsoDate();

  const [selection, setSelection] = useState<FilterSelection>({
    tripId: null,
    day: 'auto',
    category: null,
  });

  const places = useMemo(
    () => state.places.filter((place) => place.tripId === state.activeTripId),
    [state.places, state.activeTripId],
  );
  const dayOptions = useMemo(
    () => buildMapDayOptions(activeTrip, places, today),
    [activeTrip, places, today],
  );
  const categories = useMemo(() => availableMapCategories(places), [places]);
  const defaultDay = useMemo(() => defaultSelectedDay(dayOptions, places), [dayOptions, places]);

  const activeSelection =
    selection.tripId === state.activeTripId
      ? selection
      : { tripId: state.activeTripId, day: 'auto' as const, category: null };

  const selectedDay =
    activeSelection.day === 'auto'
      ? defaultDay
      : activeSelection.day !== null && dayOptions.some((opt) => opt.date === activeSelection.day)
        ? activeSelection.day
        : null;

  const selectedCategory =
    activeSelection.category !== null && categories.includes(activeSelection.category)
      ? activeSelection.category
      : null;

  const hasActiveFilter = selectedDay !== null || selectedCategory !== null;

  const filteredPlaces = useMemo(
    () => filterPlacesForMap(places, { day: selectedDay, category: selectedCategory }),
    [places, selectedCategory, selectedDay],
  );

  const cardState = useMemo(() => nextStopCardState(places, today), [places, today]);
  const nextStop = cardState.kind === 'next' ? cardState.place : null;

  const placeCoordinates = useMemo(() => places.map((place) => place.coordinates), [places]);
  const destinationViewport = useMemo(
    () => resolveDestinationsViewport(destinations ?? [], centers, placeCoordinates),
    [destinations, centers, placeCoordinates],
  );
  const filteredRegion = useMemo(
    () =>
      regionForFilteredPlaces({
        filteredPlaces,
        destinations: destinations ?? [],
        centers,
        fallbackPlaces: places,
      }),
    [centers, destinations, filteredPlaces, places],
  );
  const region = hasActiveFilter ? filteredRegion : destinationViewport.region;
  const locationHint =
    activeTrip && !destinationViewport.hasLocation
      ? 'No coordinates yet. Add a location to a stop to center the map.'
      : undefined;

  const recenter = useMemo(() => {
    if (hasActiveFilter) {
      return {
        region: filteredRegion,
        scope:
          selectedDay !== null && selectedCategory === null ? ('day' as const) : ('trip' as const),
        accessibilityLabel:
          selectedDay !== null && selectedCategory === null
            ? 'Recenter map on day route'
            : 'Recenter map on filtered stops',
      };
    }
    return recenterTarget({
      places,
      destinations: destinations ?? [],
      centers,
      nextStop,
      today,
    });
  }, [
    destinations,
    centers,
    filteredRegion,
    hasActiveFilter,
    nextStop,
    places,
    selectedCategory,
    selectedDay,
    today,
  ]);

  const label = useMemo(() => regionLabel(destinations ?? []), [destinations]);
  const pins = useMemo(
    () =>
      pinsFromPlaces(filteredPlaces, pinAppearance).map((pin) => ({
        ...pin,
        emphasized: pin.id === nextStop?.id,
      })),
    [filteredPlaces, nextStop?.id],
  );

  const floatingCard =
    cardState.kind === 'next' || cardState.kind === 'all-done' ? (
      <NextStopCard
        state={cardState}
        today={today}
        onCenter={(target) => {
          if (
            cardState.kind === 'next' &&
            hasActiveFilter &&
            !filteredPlaces.some((place) => place.id === cardState.place.id)
          ) {
            setSelection({
              tripId: state.activeTripId,
              day:
                selectedDay !== null && cardState.place.date !== selectedDay ? null : selectedDay,
              category:
                selectedCategory !== null && cardState.place.category !== selectedCategory
                  ? null
                  : selectedCategory,
            });
            requestAnimationFrame(() => mapRef.current?.focusRegion(target));
            return;
          }
          mapRef.current?.focusRegion(target);
        }}
        onOpenDetails={(place) => router.push(`/place/${place.id}`)}
      />
    ) : null;

  const emptyMessage =
    hasActiveFilter && places.length > 0 ? 'No stops match the active filters.' : undefined;
  const handleClearFilters =
    hasActiveFilter && places.length > 0
      ? () =>
          setSelection({
            tripId: state.activeTripId,
            day: null,
            category: null,
          })
      : undefined;

  function handleSelectDay(day: string | null) {
    setSelection({
      tripId: state.activeTripId,
      day,
      category: selectedCategory,
    });
  }

  function handleSelectCategory(category: PlaceCategory | null) {
    setSelection({
      tripId: state.activeTripId,
      day: selectedDay,
      category,
    });
  }

  const bottomPadding = isWeb ? (isDesktop ? 24 : 16) : Math.max(insets.bottom, 12);

  return (
    <View
      style={[
        styles.screen,
        { backgroundColor: theme.canvas, paddingBottom: bottomPadding },
        isDesktop && styles.screenDesktop,
      ]}
    >
      <View style={[styles.content, isDesktop && styles.contentDesktop]}>
        <MapFilterBar
          dayOptions={dayOptions}
          categories={categories}
          selectedDay={selectedDay}
          selectedCategory={selectedCategory}
          onSelectDay={handleSelectDay}
          onSelectCategory={handleSelectCategory}
        />
        <View style={styles.mapSlot}>
          <TripMap
            ref={mapRef}
            pins={pins}
            region={region}
            recenterRegion={recenter.region}
            recenterLabel={recenter.accessibilityLabel}
            regionLabel={label}
            locationHint={locationHint}
            floatingCard={floatingCard}
            emptyMessage={emptyMessage}
            onClearFilters={handleClearFilters}
            onPinPress={(pin) => router.push(`/place/${pin.id}`)}
          />
        </View>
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
  content: {
    flex: 1,
    width: '100%',
    minHeight: 0,
  },
  contentDesktop: {
    maxWidth: Layout.maxContentWidth - 24,
  },
  mapSlot: {
    flex: 1,
    width: '100%',
    minHeight: 0,
  },
});
