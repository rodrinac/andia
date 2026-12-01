import type { MediaItem, PlacePin, Trip } from '@/types/trip';

import { moveStop, placeStop, type MoveDirection } from '../utils/stop-order.ts';

export const STORAGE_KEY = 'andia_trip_data';

/**
 * Storage schema versions:
 * - v0 (unversioned legacy): `{ trip, places }`
 * - v1 (unversioned pre-media): `{ trips, activeTripId, places }`
 * - v2 (current): `{ schemaVersion: 2, trips, activeTripId, places, media }`
 */
export const CURRENT_SCHEMA_VERSION = 2;

export const MAX_MEDIA_PER_PLACE = 4;

export interface TripState {
  trips: Trip[];
  activeTripId: string | null;
  places: PlacePin[];
  media: MediaItem[];
}

export interface PersistedTripData extends TripState {
  schemaVersion: number;
}

export type TripAction =
  | { type: 'CREATE_TRIP'; trip: Trip }
  | { type: 'SET_ACTIVE_TRIP'; tripId: string }
  | { type: 'UPDATE_TRIP'; trip: Trip }
  | { type: 'DELETE_TRIP'; id: string }
  | { type: 'CLEAR_ALL_DATA' }
  | { type: 'ADD_PLACE'; place: PlacePin }
  | { type: 'UPDATE_PLACE'; place: PlacePin }
  | { type: 'DELETE_PLACE'; id: string }
  | { type: 'MOVE_PLACE'; id: string; direction: MoveDirection }
  | { type: 'ADD_MEDIA'; media: MediaItem }
  | { type: 'UPDATE_MEDIA'; media: MediaItem }
  | { type: 'REMOVE_MEDIA'; id: string }
  | { type: 'REORDER_MEDIA'; placePinId: string; orderedIds: string[] }
  | { type: 'LOAD_DATA'; state: TripState };

export const initialState: TripState = {
  trips: [],
  activeTripId: null,
  places: [],
  media: [],
};

/** Returns media attached to a place in persisted gallery order (`sortOrder` ascending). */
export function getMediaForPlace(media: readonly MediaItem[], placePinId: string): MediaItem[] {
  return media
    .filter((item) => item.placePinId === placePinId)
    .map((item, index) => ({ item, index }))
    .sort((a, b) => a.item.sortOrder - b.item.sortOrder || a.index - b.index)
    .map(({ item }) => item);
}

/** True when a place still has room under the 4-item media limit. */
export function canAddMediaToPlace(media: readonly MediaItem[], placePinId: string): boolean {
  let count = 0;
  for (const item of media) {
    if (item.placePinId === placePinId) {
      count += 1;
      if (count >= MAX_MEDIA_PER_PLACE) return false;
    }
  }
  return true;
}

function renumberItems(items: readonly MediaItem[]): MediaItem[] {
  return items.map((item, index) =>
    item.sortOrder === index ? item : { ...item, sortOrder: index },
  );
}

export function tripReducer(state: TripState, action: TripAction): TripState {
  switch (action.type) {
    case 'CREATE_TRIP':
      return {
        ...state,
        trips: [...state.trips, action.trip],
        activeTripId: action.trip.id,
      };
    case 'SET_ACTIVE_TRIP':
      return {
        ...state,
        activeTripId: state.trips.some((trip) => trip.id === action.tripId)
          ? action.tripId
          : state.activeTripId,
      };
    case 'UPDATE_TRIP':
      return {
        ...state,
        trips: state.trips.map((trip) => (trip.id === action.trip.id ? action.trip : trip)),
      };
    case 'DELETE_TRIP': {
      if (!state.trips.some((trip) => trip.id === action.id)) return state;
      const trips = state.trips.filter((trip) => trip.id !== action.id);
      const removedPlaceIds = new Set(
        state.places.filter((place) => place.tripId === action.id).map((place) => place.id),
      );
      const places = state.places.filter((place) => place.tripId !== action.id);
      const media =
        removedPlaceIds.size === 0
          ? state.media
          : state.media.filter((item) => !removedPlaceIds.has(item.placePinId));
      const activeTripId =
        state.activeTripId === action.id ? (trips[0]?.id ?? null) : state.activeTripId;
      return {
        trips,
        activeTripId,
        places,
        media,
      };
    }
    case 'CLEAR_ALL_DATA':
      return initialState;
    case 'ADD_PLACE':
      return { ...state, places: placeStop(state.places, action.place) };
    case 'UPDATE_PLACE': {
      const current = state.places.find((p) => p.id === action.place.id);
      // Updating a stop that no longer exists (deleted elsewhere) must not bring it back.
      if (!current) return state;
      // A new day or start time re-slots the stop; anything else keeps its place in the day.
      const reslot =
        current.date !== action.place.date || current.startTime !== action.place.startTime;
      return {
        ...state,
        places: reslot
          ? placeStop(state.places, action.place)
          : state.places.map((p) => (p.id === action.place.id ? action.place : p)),
      };
    }
    case 'MOVE_PLACE':
      return { ...state, places: moveStop(state.places, action.id, action.direction) };
    case 'DELETE_PLACE': {
      const places = state.places.filter((p) => p.id !== action.id);
      const media = state.media.filter((item) => item.placePinId !== action.id);
      if (places.length === state.places.length && media.length === state.media.length) {
        return state;
      }
      return {
        ...state,
        places,
        media,
      };
    }
    case 'ADD_MEDIA': {
      const item = action.media;
      if (!item.id || !item.placePinId || !item.uri) return state;
      if (state.media.some((existing) => existing.id === item.id)) return state;
      if (!state.places.some((place) => place.id === item.placePinId)) return state;

      const existingForPlace = getMediaForPlace(state.media, item.placePinId);
      if (existingForPlace.length >= MAX_MEDIA_PER_PLACE) return state;

      const others = state.media.filter((existing) => existing.placePinId !== item.placePinId);
      const nextForPlace = renumberItems([...existingForPlace, item]);
      return {
        ...state,
        media: [...others, ...nextForPlace],
      };
    }
    case 'UPDATE_MEDIA': {
      const next = action.media;
      if (!next.id || !next.placePinId || !next.uri) return state;
      const current = state.media.find((item) => item.id === next.id);
      // Updating media that was already removed must not bring it back.
      if (!current) return state;

      if (next.placePinId === current.placePinId) {
        const updated: MediaItem = { ...next, sortOrder: current.sortOrder };
        return {
          ...state,
          media: state.media.map((item) => (item.id === next.id ? updated : item)),
        };
      }

      // Moving media to another stop still requires that stop to exist and stay under the cap.
      if (!state.places.some((place) => place.id === next.placePinId)) return state;
      const targetMedia = getMediaForPlace(state.media, next.placePinId);
      if (targetMedia.length >= MAX_MEDIA_PER_PLACE) return state;

      const remainingSource = renumberItems(
        getMediaForPlace(state.media, current.placePinId).filter((item) => item.id !== next.id),
      );
      const nextTarget = renumberItems([...targetMedia, next]);
      const others = state.media.filter(
        (item) => item.placePinId !== current.placePinId && item.placePinId !== next.placePinId,
      );
      return {
        ...state,
        media: [...others, ...remainingSource, ...nextTarget],
      };
    }
    case 'REMOVE_MEDIA': {
      const target = state.media.find((item) => item.id === action.id);
      if (!target) return state;

      const others = state.media.filter((item) => item.placePinId !== target.placePinId);
      const remainingForPlace = renumberItems(
        getMediaForPlace(state.media, target.placePinId).filter((item) => item.id !== action.id),
      );
      return {
        ...state,
        media: [...others, ...remainingForPlace],
      };
    }
    case 'REORDER_MEDIA': {
      const placeMedia = getMediaForPlace(state.media, action.placePinId);
      if (placeMedia.length <= 1) return state;

      const byId = new Map(placeMedia.map((item) => [item.id, item]));
      const ordered: MediaItem[] = [];
      const seen = new Set<string>();

      for (const id of action.orderedIds) {
        const item = byId.get(id);
        if (item && !seen.has(id)) {
          ordered.push(item);
          seen.add(id);
        }
      }
      for (const item of placeMedia) {
        if (!seen.has(item.id)) {
          ordered.push(item);
        }
      }

      const unchanged = ordered.every(
        (item, index) => item.id === placeMedia[index].id && item.sortOrder === index,
      );
      if (unchanged) return state;

      const others = state.media.filter((item) => item.placePinId !== action.placePinId);
      return {
        ...state,
        media: [...others, ...renumberItems(ordered)],
      };
    }
    case 'LOAD_DATA':
      return action.state;
    default:
      return state;
  }
}

export function serializeTripState(state: TripState): PersistedTripData {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    trips: state.trips,
    activeTripId: state.activeTripId,
    places: state.places,
    media: state.media,
  };
}

function isTrip(value: unknown): value is Trip {
  if (!value || typeof value !== 'object') return false;
  const trip = value as Trip;
  return (
    typeof trip.id === 'string' &&
    typeof trip.title === 'string' &&
    typeof trip.startDate === 'string' &&
    typeof trip.endDate === 'string' &&
    Array.isArray(trip.destinations)
  );
}

function isMediaItem(value: unknown): value is MediaItem {
  if (!value || typeof value !== 'object') return false;
  const item = value as MediaItem;
  return (
    typeof item.id === 'string' &&
    item.id.length > 0 &&
    typeof item.placePinId === 'string' &&
    item.placePinId.length > 0 &&
    (item.type === 'photo' || item.type === 'video') &&
    typeof item.uri === 'string' &&
    item.uri.length > 0 &&
    typeof item.createdAt === 'string' &&
    (item.caption === undefined || typeof item.caption === 'string') &&
    typeof item.sortOrder === 'number' &&
    Number.isFinite(item.sortOrder)
  );
}

function normalizeMedia(rawMedia: unknown): MediaItem[] {
  if (!Array.isArray(rawMedia)) return [];

  const seenIds = new Set<string>();
  const byPlace = new Map<string, MediaItem[]>();

  for (const entry of rawMedia) {
    if (!isMediaItem(entry) || seenIds.has(entry.id)) continue;
    seenIds.add(entry.id);
    const list = byPlace.get(entry.placePinId);
    if (list) list.push(entry);
    else byPlace.set(entry.placePinId, [entry]);
  }

  const normalized: MediaItem[] = [];
  for (const items of byPlace.values()) {
    const sorted = items
      .map((item, index) => ({ item, index }))
      .sort((a, b) => a.item.sortOrder - b.item.sortOrder || a.index - b.index)
      .slice(0, MAX_MEDIA_PER_PLACE)
      .map(({ item }, index) => (item.sortOrder === index ? item : { ...item, sortOrder: index }));
    normalized.push(...sorted);
  }

  return normalized;
}

/** Older builds saved titles as "<emoji> <place>"; the emoji now lives only in `trip.emoji`. */
function withoutEmojiPrefix(trip: Trip): Trip {
  if (!trip.emoji || !trip.title.startsWith(trip.emoji)) return trip;
  const title = trip.title.slice(trip.emoji.length).trim();
  return title ? { ...trip, title } : trip;
}

/**
 * Validates and migrates persisted storage JSON (v0 legacy single-trip, v1 unversioned
 * multi-trip, or v2+ versioned with media) into the current `TripState`.
 */
export function normalizeLoadedState(raw: unknown): TripState | null {
  if (!raw || typeof raw !== 'object') return null;
  const parsed = raw as {
    schemaVersion?: unknown;
    trip?: unknown;
    trips?: unknown;
    activeTripId?: unknown;
    places?: unknown;
    media?: unknown;
  };

  if (parsed.schemaVersion !== undefined) {
    if (
      typeof parsed.schemaVersion !== 'number' ||
      !Number.isInteger(parsed.schemaVersion) ||
      parsed.schemaVersion < 0
    ) {
      return null;
    }
  }

  if (!Array.isArray(parsed.places)) return null;

  const version = parsed.schemaVersion ?? null;

  // v0 legacy shape migration: { trip, places }
  if ((version === null || version === 0) && isTrip(parsed.trip)) {
    return {
      trips: [withoutEmojiPrefix(parsed.trip)],
      activeTripId: parsed.trip.id,
      places: parsed.places as PlacePin[],
      media: normalizeMedia(parsed.media),
    };
  }

  // v1 (unversioned or schemaVersion: 1) and v2+ ({ schemaVersion, trips, activeTripId, places, media })
  if (Array.isArray(parsed.trips) && parsed.trips.every(isTrip)) {
    const trips = parsed.trips.map(withoutEmojiPrefix);
    const activeTripId =
      typeof parsed.activeTripId === 'string' &&
      trips.some((trip) => trip.id === parsed.activeTripId)
        ? parsed.activeTripId
        : (trips[0]?.id ?? null);

    return {
      trips,
      activeTripId,
      places: parsed.places as PlacePin[],
      media: normalizeMedia(parsed.media),
    };
  }

  return null;
}
