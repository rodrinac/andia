import type { MediaItem, PlacePin, Trip } from '@/types/trip';

import { getMediaForPlace } from '../store/trip-state.ts';
import { orderDayStops } from './stop-order.ts';
import { getDaysBetween, isIsoDate, MAX_TRIP_DAYS } from './trip-dates.ts';

const LONG_WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export interface AlbumPlaceSection {
  place: PlacePin;
  media: MediaItem[];
}

export interface AlbumDaySection {
  date: string;
  dayNumber: number;
  places: AlbumPlaceSection[];
  mediaCount: number;
}

export interface TripAlbum {
  days: AlbumDaySection[];
  totalMedia: number;
  totalPlacesWithMedia: number;
}

/**
 * Formats an ISO date (`YYYY-MM-DD`) as `"Saturday, Apr 10"` without local-timezone drift.
 */
export function formatAlbumDayDate(date: string): string {
  if (!isIsoDate(date)) return date;
  const d = new Date(`${date}T00:00:00Z`);
  return `${LONG_WEEKDAYS[d.getUTCDay()]}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/**
 * Groups the active trip's media by day and stop in exact timeline and gallery order.
 * Stops without media and days without media-bearing stops are omitted so the album
 * focuses on captured memories while keeping each day's timeline numbering intact.
 */
export function buildTripAlbum(
  trip: Pick<Trip, 'id' | 'startDate' | 'endDate'> | undefined,
  places: readonly PlacePin[],
  media: readonly MediaItem[],
): TripAlbum {
  if (!trip || !isIsoDate(trip.startDate) || !isIsoDate(trip.endDate)) {
    return { days: [], totalMedia: 0, totalPlacesWithMedia: 0 };
  }
  if (trip.startDate > trip.endDate) {
    return { days: [], totalMedia: 0, totalPlacesWithMedia: 0 };
  }

  const tripDays = getDaysBetween(trip.startDate, trip.endDate).slice(0, MAX_TRIP_DAYS);
  const placesByDate = new Map<string, PlacePin[]>();
  for (const place of places) {
    if (place.tripId !== trip.id) continue;
    const list = placesByDate.get(place.date);
    if (list) list.push(place);
    else placesByDate.set(place.date, [place]);
  }

  const days: AlbumDaySection[] = [];
  let totalMedia = 0;
  let totalPlacesWithMedia = 0;

  tripDays.forEach((date, index) => {
    const dayStops = orderDayStops(placesByDate.get(date) ?? []);
    const placeSections: AlbumPlaceSection[] = [];
    let dayMediaCount = 0;

    for (const place of dayStops) {
      const placeMedia = getMediaForPlace(media, place.id);
      if (placeMedia.length === 0) continue;
      placeSections.push({ place, media: placeMedia });
      dayMediaCount += placeMedia.length;
    }

    if (placeSections.length > 0) {
      days.push({
        date,
        dayNumber: index + 1,
        places: placeSections,
        mediaCount: dayMediaCount,
      });
      totalMedia += dayMediaCount;
      totalPlacesWithMedia += placeSections.length;
    }
  });

  return { days, totalMedia, totalPlacesWithMedia };
}
