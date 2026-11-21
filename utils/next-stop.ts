import type { PlacePin } from '@/types/trip';

/**
 * Itinerary order for a day list and for "up next".
 * Date first, then start time when both stops have one, then sequence.
 * A stop with no time keeps its sequence slot, same as the timeline.
 */
export function compareStops(a: PlacePin, b: PlacePin): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;

  if (a.startTime && b.startTime) {
    if (a.startTime < b.startTime) return -1;
    if (a.startTime > b.startTime) return 1;
  }

  return a.sequenceOrder - b.sequenceOrder;
}

/**
 * First still-planned stop on or after `today` (YYYY-MM-DD).
 * Earlier days stay out of the highlight even if they are still planned.
 * The timeline and the map both call this so the highlight cannot drift.
 */
export function findNextStop(places: readonly PlacePin[], today: string): PlacePin | null {
  let next: PlacePin | null = null;

  for (const place of places) {
    if (place.status !== 'planned') continue;
    if (place.date < today) continue;
    if (!next || compareStops(place, next) < 0) next = place;
  }

  return next;
}
