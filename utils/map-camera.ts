import type { PlacePin } from '@/types/trip';

import {
  finiteCoordinate,
  regionForDestinations,
  type DestinationCenters,
  regionForPlace,
  type MapCoordinate,
  type MapRegion,
} from './map-viewport.ts';
import { findNextStop } from './next-stop.ts';

const ROUTE_MIN_DELTA = 0.02;
const ROUTE_PAD_RATIO = 0.45;

export type RecenterScope = 'day' | 'trip' | 'destination';

export interface RecenterTarget {
  region: MapRegion;
  scope: RecenterScope;
  accessibilityLabel: string;
}

export type NextStopCardState =
  | { kind: 'empty' }
  | {
      kind: 'next';
      place: PlacePin;
      canCenter: boolean;
      focusRegion: MapRegion | null;
    }
  | {
      kind: 'all-done';
      visitedCount: number;
      skippedCount: number;
      summary: string;
    }
  | { kind: 'none-upcoming' };

function validCoordinatesFrom(places: readonly Pick<PlacePin, 'coordinates'>[]): MapCoordinate[] {
  const points: MapCoordinate[] = [];
  for (const place of places) {
    const coord = finiteCoordinate(place.coordinates);
    if (coord) points.push(coord);
  }
  return points;
}

function preferredCoordinatesFrom(
  places: readonly Pick<PlacePin, 'coordinates' | 'status'>[],
): MapCoordinate[] {
  const active = validCoordinatesFrom(places.filter((place) => place.status !== 'skipped'));
  if (active.length > 0) return active;
  return validCoordinatesFrom(places);
}

/**
 * Tight camera target for a single stop. Returns null when the stop has no
 * saved finite coordinates so callers can disable centering gracefully.
 */
export function focusRegionForStop(
  stop: Pick<PlacePin, 'city' | 'coordinates'> | null | undefined,
): MapRegion | null {
  if (!stop) return null;
  const coord = finiteCoordinate(stop.coordinates);
  if (!coord) return null;
  return regionForPlace(stop.city, coord);
}

/**
 * Frames one or more coordinates with generous padding so pins stay clear of
 * the region chip and floating next-stop card.
 */
export function regionForPoints(points: readonly (MapCoordinate | undefined)[]): MapRegion | null {
  const valid: MapCoordinate[] = [];
  for (const point of points) {
    const coord = finiteCoordinate(point);
    if (coord) valid.push(coord);
  }
  if (valid.length === 0) return null;
  if (valid.length === 1) {
    return {
      latitude: valid[0].latitude,
      longitude: valid[0].longitude,
      latitudeDelta: ROUTE_MIN_DELTA,
      longitudeDelta: ROUTE_MIN_DELTA,
    };
  }

  let minLat = valid[0].latitude;
  let maxLat = valid[0].latitude;
  let minLng = valid[0].longitude;
  let maxLng = valid[0].longitude;
  for (const point of valid) {
    if (point.latitude < minLat) minLat = point.latitude;
    if (point.latitude > maxLat) maxLat = point.latitude;
    if (point.longitude < minLng) minLng = point.longitude;
    if (point.longitude > maxLng) maxLng = point.longitude;
  }

  const latSpan = maxLat - minLat;
  const lngSpan = maxLng - minLng;
  const multiplier = 1 + ROUTE_PAD_RATIO * 2;

  return {
    latitude: (minLat + maxLat) / 2,
    longitude: (minLng + maxLng) / 2,
    latitudeDelta: Math.max(latSpan * multiplier, ROUTE_MIN_DELTA),
    longitudeDelta: Math.max(lngSpan * multiplier, ROUTE_MIN_DELTA),
  };
}

/**
 * Picks the camera target for the Recenter button:
 * 1. The active day's route (next stop's day, or today when no next stop exists).
 * 2. All coordinated stops in the trip if the active day has no pinned stops.
 * 3. The trip's destination region when no stops have coordinates yet.
 */
export function recenterTarget({
  places,
  destinations,
  centers,
  nextStop,
  today,
}: {
  places: readonly Pick<PlacePin, 'date' | 'coordinates' | 'status'>[];
  destinations: readonly string[];
  centers?: DestinationCenters;
  nextStop: Pick<PlacePin, 'date'> | null;
  today: string;
}): RecenterTarget {
  const focusDate = nextStop?.date ?? today;
  const dayPoints = preferredCoordinatesFrom(places.filter((place) => place.date === focusDate));
  const dayRegion = regionForPoints(dayPoints);
  if (dayRegion) {
    return {
      region: dayRegion,
      scope: 'day',
      accessibilityLabel: 'Recenter map on day route',
    };
  }

  const tripPoints = preferredCoordinatesFrom(places);
  const tripRegion = regionForPoints(tripPoints);
  if (tripRegion) {
    return {
      region: tripRegion,
      scope: 'trip',
      accessibilityLabel: 'Recenter map on trip stops',
    };
  }

  return {
    region: regionForDestinations(destinations, centers),
    scope: 'destination',
    accessibilityLabel: 'Recenter map',
  };
}

function formatCompletionSummary(visitedCount: number, skippedCount: number): string {
  const parts: string[] = [];
  if (visitedCount > 0) parts.push(`${visitedCount} visited`);
  if (skippedCount > 0) parts.push(`${skippedCount} skipped`);
  return parts.join(' · ');
}

/**
 * Resolves what the floating card on the Map tab should render.
 */
export function nextStopCardState(places: readonly PlacePin[], today: string): NextStopCardState {
  if (places.length === 0) return { kind: 'empty' };

  const nextStop = findNextStop(places, today);
  if (nextStop) {
    const focusRegion = focusRegionForStop(nextStop);
    return {
      kind: 'next',
      place: nextStop,
      canCenter: focusRegion !== null,
      focusRegion,
    };
  }

  const allCompleted = places.every((place) => place.status !== 'planned');
  if (allCompleted) {
    const visitedCount = places.filter((place) => place.status === 'visited').length;
    const skippedCount = places.filter((place) => place.status === 'skipped').length;
    return {
      kind: 'all-done',
      visitedCount,
      skippedCount,
      summary: formatCompletionSummary(visitedCount, skippedCount),
    };
  }

  return { kind: 'none-upcoming' };
}
