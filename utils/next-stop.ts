import type { PlacePin } from '@/types/trip';

import { sortItinerary } from './stop-order.ts';

/**
 * First still-planned stop on or after `today` (YYYY-MM-DD).
 * Earlier days stay out of the highlight even if they are still planned.
 * The timeline and the map both call this so the highlight cannot drift.
 */
export function findNextStop(places: readonly PlacePin[], today: string): PlacePin | null {
  return (
    sortItinerary(places).find((place) => place.status === 'planned' && place.date >= today) ?? null
  );
}
