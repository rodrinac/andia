import type { PlaceCategory, PlacePin, Trip } from '@/types/trip';

import { regionForPoints } from './map-camera.ts';
import {
  finiteCoordinate,
  regionForDestinations,
  type DestinationCenters,
  type MapRegion,
} from './map-viewport.ts';
import { getDaysBetween, isIsoDate, MAX_TRIP_DAYS } from './trip-dates.ts';

export const PLACE_CATEGORIES: readonly PlaceCategory[] = [
  'attraction',
  'hostel',
  'food',
  'transit',
  'photo-spot',
  'tip',
];

export type MapDayOption = {
  date: string;
  dayNumber: number;
  isToday: boolean;
  stopCount: number;
};

export type MapFilterState = {
  day: string | null;
  category: PlaceCategory | null;
};

/**
 * Builds the ordered list of trip day options from the trip's date range,
 * annotating which day matches `today` and how many stops fall on each day.
 */
export function buildMapDayOptions(
  trip: Pick<Trip, 'startDate' | 'endDate'> | undefined,
  places: readonly Pick<PlacePin, 'date'>[],
  today: string,
): MapDayOption[] {
  if (!trip || !isIsoDate(trip.startDate) || !isIsoDate(trip.endDate)) return [];
  if (trip.startDate > trip.endDate) return [];

  const counts = new Map<string, number>();
  for (const place of places) {
    counts.set(place.date, (counts.get(place.date) ?? 0) + 1);
  }

  return getDaysBetween(trip.startDate, trip.endDate)
    .slice(0, MAX_TRIP_DAYS)
    .map((date, index) => ({
      date,
      dayNumber: index + 1,
      isToday: date === today,
      stopCount: counts.get(date) ?? 0,
    }));
}

/**
 * Returns the categories present in `places`, ordered consistently with the
 * canonical category list so chips stay predictable across days.
 */
export function availableMapCategories(
  places: readonly Pick<PlacePin, 'category'>[],
): PlaceCategory[] {
  const present = new Set<PlaceCategory>();
  for (const place of places) {
    present.add(place.category);
  }
  return PLACE_CATEGORIES.filter((category) => present.has(category));
}

/**
 * Picks the default day filter when opening the Map tab:
 * - During a multi-day trip (`today` within the trip range), selects `today`
 *   when today has stops (or when the trip has no stops yet), so the active
 *   travel day is focused immediately.
 * - Falls back to `null` (All days) outside the trip, on single-day trips, or
 *   when stops exist only on other days so pins are not hidden unexpectedly.
 */
export function defaultSelectedDay(
  dayOptions: readonly MapDayOption[],
  places: readonly Pick<PlacePin, 'date'>[],
): string | null {
  if (dayOptions.length <= 1) return null;
  const todayOption = dayOptions.find((option) => option.isToday);
  if (!todayOption) return null;
  if (places.length === 0 || todayOption.stopCount > 0) {
    return todayOption.date;
  }
  return null;
}

/**
 * Filters trip places by the active day and/or category selection.
 */
export function filterPlacesForMap<T extends Pick<PlacePin, 'date' | 'category'>>(
  places: readonly T[],
  filter: MapFilterState,
): T[] {
  if (filter.day === null && filter.category === null) {
    return [...places];
  }
  return places.filter((place) => {
    if (filter.day !== null && place.date !== filter.day) return false;
    if (filter.category !== null && place.category !== filter.category) return false;
    return true;
  });
}

/**
 * Computes a camera region framing every coordinated pin in the filtered set,
 * falling back to the trip's destination region (or trip stop coordinates) when none have coordinates.
 */
export function regionForFilteredPlaces({
  filteredPlaces,
  destinations,
  centers,
  fallbackPlaces,
}: {
  filteredPlaces: readonly Pick<PlacePin, 'coordinates'>[];
  destinations: readonly string[];
  centers?: DestinationCenters;
  fallbackPlaces?: readonly Pick<PlacePin, 'coordinates'>[];
}): MapRegion {
  const coordinates = filteredPlaces.flatMap((place) => {
    const coord = finiteCoordinate(place.coordinates);
    return coord ? [coord] : [];
  });
  const fallbackCoords = (fallbackPlaces ?? []).map((place) => place.coordinates);
  return (
    regionForPoints(coordinates) ?? regionForDestinations(destinations, centers, fallbackCoords)
  );
}
