import type { PlacePin } from '@/types/trip';

/**
 * Ordering rule for stops within a day:
 * - `sequenceOrder` gives every stop a slot.
 * - Stops without a start time stay in their own slot, so they can be moved anywhere.
 * - Stops with a start time fill the remaining slots in time order, so a 09:00 stop is never
 *   shown after a 15:00 one. Stops sharing the same time keep their slot order.
 *
 * Unlike a pairwise comparator, this is a total order even when timed and untimed stops mix.
 */
export function orderDayStops(stops: readonly PlacePin[]): PlacePin[] {
  const bySlot = [...stops].sort(
    (a, b) => a.sequenceOrder - b.sequenceOrder || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const timed = bySlot
    .filter((stop) => stop.startTime)
    .sort((a, b) => (a.startTime! < b.startTime! ? -1 : a.startTime! > b.startTime! ? 1 : 0));

  let nextTimed = 0;
  return bySlot.map((stop) => (stop.startTime ? timed[nextTimed++] : stop));
}

/** Every stop in itinerary order: by date, then `orderDayStops` within each day. */
export function sortItinerary(stops: readonly PlacePin[]): PlacePin[] {
  const byDate = new Map<string, PlacePin[]>();
  for (const stop of stops) {
    const day = byDate.get(stop.date);
    if (day) day.push(stop);
    else byDate.set(stop.date, [stop]);
  }

  return [...byDate.keys()].sort().flatMap((date) => orderDayStops(byDate.get(date)!));
}

function sameDay(a: PlacePin, b: PlacePin) {
  return a.tripId === b.tripId && a.date === b.date;
}

/** Writes `sequenceOrder = index` for the given day order, leaving every other stop untouched. */
function applyDayOrder(places: readonly PlacePin[], day: readonly PlacePin[]): PlacePin[] {
  const slots = new Map(day.map((stop, index) => [stop.id, index]));
  const updated = new Map(day.map((stop) => [stop.id, stop]));
  return places.map((place) => {
    const slot = slots.get(place.id);
    if (slot === undefined) return place;
    const stop = updated.get(place.id)!;
    return stop.sequenceOrder === slot ? stop : { ...stop, sequenceOrder: slot };
  });
}

export type MoveDirection = 'up' | 'down';

/** Why a stop can't move: it's already at that end of the day, or a start time pins it. */
export type MoveBlock = 'edge' | 'time';

/**
 * Same answer as `getMoveBlock`, for a day that is already in `orderDayStops` order.
 * The timeline renders each day that way, so it can ask per card without re-sorting.
 */
export function getMoveBlockInDay(
  day: readonly PlacePin[],
  index: number,
  direction: MoveDirection,
): MoveBlock | null {
  const stop = day[index];
  const neighbor = day[direction === 'up' ? index - 1 : index + 1];
  if (!stop || !neighbor) return 'edge';

  // Swapping two stops with different times would be undone by the time order anyway.
  if (stop.startTime && neighbor.startTime && stop.startTime !== neighbor.startTime) {
    return 'time';
  }

  return null;
}

export function getMoveBlock(
  places: readonly PlacePin[],
  id: string,
  direction: MoveDirection,
): MoveBlock | null {
  const stop = places.find((place) => place.id === id);
  if (!stop) return 'edge';

  const day = orderDayStops(places.filter((place) => sameDay(place, stop)));
  return getMoveBlockInDay(
    day,
    day.findIndex((place) => place.id === id),
    direction,
  );
}

/** Swaps a stop with its neighbor in the day and renumbers that day's `sequenceOrder`. */
export function moveStop(
  places: readonly PlacePin[],
  id: string,
  direction: MoveDirection,
): PlacePin[] {
  if (getMoveBlock(places, id, direction) !== null) return [...places];

  const stop = places.find((place) => place.id === id)!;
  const day = orderDayStops(places.filter((place) => sameDay(place, stop)));
  const index = day.findIndex((place) => place.id === id);
  const target = direction === 'up' ? index - 1 : index + 1;
  [day[index], day[target]] = [day[target], day[index]];

  return applyDayOrder(places, day);
}

/**
 * Adds or re-slots a stop in its day: a timed stop goes right before the first later-timed
 * stop, an untimed one goes last. The rest of the day keeps its order.
 */
export function placeStop(places: readonly PlacePin[], stop: PlacePin): PlacePin[] {
  const others = places.filter((place) => place.id !== stop.id);
  const day = orderDayStops(others.filter((place) => sameDay(place, stop)));

  let index = day.length;
  if (stop.startTime) {
    const later = day.findIndex((place) => place.startTime && place.startTime > stop.startTime!);
    if (later !== -1) index = later;
  }
  day.splice(index, 0, stop);

  const exists = others.length !== places.length;
  const withStop = exists
    ? places.map((place) => (place.id === stop.id ? stop : place))
    : [...places, stop];
  return applyDayOrder(withStop, day);
}
