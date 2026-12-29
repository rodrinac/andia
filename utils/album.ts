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

export interface AlbumHighlightItem {
  media: MediaItem;
  place: PlacePin;
  dayNumber: number;
  date: string;
}

export interface TripAlbum {
  days: AlbumDaySection[];
  totalMedia: number;
  totalPlacesWithMedia: number;
}

interface TimelineDayStops {
  date: string;
  dayNumber: number;
  stops: PlacePin[];
}

function getTimelineDayStops(
  trip: Pick<Trip, 'id' | 'startDate' | 'endDate'> | undefined,
  places: readonly PlacePin[],
): TimelineDayStops[] {
  if (!trip || !isIsoDate(trip.startDate) || !isIsoDate(trip.endDate)) {
    return [];
  }
  if (trip.startDate > trip.endDate) {
    return [];
  }

  const tripDays = getDaysBetween(trip.startDate, trip.endDate).slice(0, MAX_TRIP_DAYS);
  const placesByDate = new Map<string, PlacePin[]>();
  for (const place of places) {
    if (place.tripId !== trip.id) continue;
    const list = placesByDate.get(place.date);
    if (list) list.push(place);
    else placesByDate.set(place.date, [place]);
  }

  return tripDays.map((date, index) => ({
    date,
    dayNumber: index + 1,
    stops: orderDayStops(placesByDate.get(date) ?? []),
  }));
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
  const timelineDays = getTimelineDayStops(trip, places);
  if (timelineDays.length === 0) {
    return { days: [], totalMedia: 0, totalPlacesWithMedia: 0 };
  }

  const days: AlbumDaySection[] = [];
  let totalMedia = 0;
  let totalPlacesWithMedia = 0;

  for (const { date, dayNumber, stops } of timelineDays) {
    const placeSections: AlbumPlaceSection[] = [];
    let dayMediaCount = 0;

    for (const place of stops) {
      const placeMedia = getMediaForPlace(media, place.id);
      if (placeMedia.length === 0) continue;
      placeSections.push({ place, media: placeMedia });
      dayMediaCount += placeMedia.length;
    }

    if (placeSections.length > 0) {
      days.push({
        date,
        dayNumber,
        places: placeSections,
        mediaCount: dayMediaCount,
      });
      totalMedia += dayMediaCount;
      totalPlacesWithMedia += placeSections.length;
    }
  }

  return { days, totalMedia, totalPlacesWithMedia };
}

/**
 * Builds the active trip's curated highlights sequence ordered by persisted `storyOrder`
 * (falling back to timeline and gallery order for items without a `storyOrder`),
 * independent of the itinerary order.
 */
export function buildTripHighlights(
  trip: Pick<Trip, 'id' | 'startDate' | 'endDate'> | undefined,
  places: readonly PlacePin[],
  media: readonly MediaItem[],
): AlbumHighlightItem[] {
  const timelineDays = getTimelineDayStops(trip, places);
  if (timelineDays.length === 0) return [];

  const placeMeta = new Map<
    string,
    { place: PlacePin; dayNumber: number; date: string; timelineRank: number }
  >();
  let timelineRank = 0;

  for (const { date, dayNumber, stops } of timelineDays) {
    for (const place of stops) {
      placeMeta.set(place.id, { place, dayNumber, date, timelineRank });
      timelineRank += 1;
    }
  }

  const entries: Array<{
    item: AlbumHighlightItem;
    timelineRank: number;
    index: number;
  }> = [];

  media.forEach((item, index) => {
    if (!item.isHighlight || item.unavailable) return;
    const meta = placeMeta.get(item.placePinId);
    if (!meta) return;
    entries.push({
      item: {
        media: item,
        place: meta.place,
        dayNumber: meta.dayNumber,
        date: meta.date,
      },
      timelineRank: meta.timelineRank,
      index,
    });
  });

  entries.sort((a, b) => {
    const orderA = a.item.media.storyOrder;
    const orderB = b.item.media.storyOrder;
    const hasA = orderA !== undefined;
    const hasB = orderB !== undefined;
    if (hasA !== hasB) return hasA ? -1 : 1;
    if (hasA && hasB && orderA !== orderB) return orderA - orderB;
    return (
      a.timelineRank - b.timelineRank ||
      a.item.media.sortOrder - b.item.media.sortOrder ||
      a.index - b.index
    );
  });

  return entries.map(({ item }) => item);
}
