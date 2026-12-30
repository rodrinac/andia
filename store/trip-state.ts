import type { MediaItem, PlacePin, Trip } from '@/types/trip';

import { moveStop, placeStop, type MoveDirection } from '../utils/stop-order.ts';
import { isEphemeralBlobUri, migrateLegacyAbsoluteMediaUri } from '../utils/media-storage.ts';

export const STORAGE_KEY = 'andia_trip_data';

/**
 * Storage schema versions:
 * - v0 (unversioned legacy): `{ trip, places }`
 * - v1 (unversioned pre-media): `{ trips, activeTripId, places }`
 * - v2: `{ schemaVersion: 2, trips, activeTripId, places, media }` (absolute native URIs)
 * - v3: `{ schemaVersion: 3, trips, activeTripId, places, media }` (relative native media paths `media/...` and web IndexedDB URIs `idb://media/...`)
 * - v4 (current): `{ schemaVersion: 4, trips, activeTripId, places, media }` (adds optional `updatedAt`/`updatedBy` sync metadata on trips, places, and media)
 */
export const CURRENT_SCHEMA_VERSION = 4;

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
  | { type: 'TOGGLE_MEDIA_HIGHLIGHT'; id: string }
  | { type: 'REORDER_STORY'; tripId: string; orderedIds: string[] }
  | { type: 'IMPORT_SHARED_TRIP'; trip: Trip; places: PlacePin[]; media?: MediaItem[] }
  | {
      type: 'APPLY_REMOTE_CHANGES';
      localTripId: string;
      tripUpdate?: Trip;
      placeUpserts: PlacePin[];
      placeDeleteIds: string[];
      mediaUpserts?: MediaItem[];
      mediaMetaUpdates?: Array<{ id: string; updatedAt?: string; updatedBy?: string }>;
      mediaDeleteIds?: string[];
    }
  | { type: 'CACHE_SHARED_MEDIA'; id: string; uri?: string; thumbUri?: string }
  | { type: 'REMOVE_REJECTED_MEDIA'; id: string }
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

function orderItemsByIds(items: readonly MediaItem[], orderedIds: readonly string[]): MediaItem[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const ordered: MediaItem[] = [];
  const seen = new Set<string>();

  for (const id of orderedIds) {
    const item = byId.get(id);
    if (item && !seen.has(id)) {
      ordered.push(item);
      seen.add(id);
    }
  }
  for (const item of items) {
    if (!seen.has(item.id)) {
      ordered.push(item);
    }
  }
  return ordered;
}

function withoutHighlight(item: MediaItem): MediaItem {
  if (!item.isHighlight && item.storyOrder === undefined) return item;
  const { isHighlight: _highlight, storyOrder: _storyOrder, ...rest } = item;
  return rest;
}

function withoutUnavailable(item: MediaItem): MediaItem {
  if (item.unavailable === undefined) return item;
  const { unavailable: _unavailable, ...rest } = item;
  return rest;
}

function getTripPlaceIds(places: readonly PlacePin[], tripId: string): Set<string> {
  const ids = new Set<string>();
  for (const place of places) {
    if (place.tripId === tripId) ids.add(place.id);
  }
  return ids;
}

/** Returns highlighted media for a trip in persisted story order (`storyOrder` ascending). */
export function getTripHighlightMedia(
  media: readonly MediaItem[],
  places: readonly PlacePin[],
  tripId: string,
): MediaItem[] {
  const placeIds = getTripPlaceIds(places, tripId);
  return media
    .filter(
      (item) => item.isHighlight === true && !item.unavailable && placeIds.has(item.placePinId),
    )
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const orderA = a.item.storyOrder ?? Number.MAX_SAFE_INTEGER;
      const orderB = b.item.storyOrder ?? Number.MAX_SAFE_INTEGER;
      return orderA - orderB || a.item.sortOrder - b.item.sortOrder || a.index - b.index;
    })
    .map(({ item }) => item);
}

function applyStoryOrder(media: readonly MediaItem[], orderedIds: readonly string[]): MediaItem[] {
  const orderById = new Map<string, number>();
  orderedIds.forEach((id, index) => orderById.set(id, index));

  return media.map((item) => {
    const nextOrder = orderById.get(item.id);
    if (nextOrder === undefined) return item;
    if (item.isHighlight === true && item.storyOrder === nextOrder) return item;
    return { ...item, isHighlight: true, storyOrder: nextOrder };
  });
}

function compactTripStory(
  media: readonly MediaItem[],
  places: readonly PlacePin[],
  tripId: string,
): MediaItem[] {
  const highlights = getTripHighlightMedia(media, places, tripId);
  if (highlights.length === 0) return [...media];
  return applyStoryOrder(
    media,
    highlights.map((item) => item.id),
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
      const removedPlace = state.places.find((p) => p.id === action.id);
      const places = state.places.filter((p) => p.id !== action.id);
      const removedHighlight = state.media.some(
        (item) => item.placePinId === action.id && item.isHighlight === true,
      );
      let media = state.media.filter((item) => item.placePinId !== action.id);
      if (places.length === state.places.length && media.length === state.media.length) {
        return state;
      }
      if (removedHighlight && removedPlace) {
        media = compactTripStory(media, places, removedPlace.tripId);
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
        const cleaned = next.unavailable
          ? { ...withoutHighlight(next), unavailable: true, sortOrder: current.sortOrder }
          : withoutUnavailable(next);
        const sanitized = cleaned.unavailable
          ? cleaned
          : cleaned.isHighlight
            ? {
                ...cleaned,
                sortOrder: current.sortOrder,
                isHighlight: true,
                storyOrder: cleaned.storyOrder ?? current.storyOrder,
              }
            : withoutHighlight({ ...cleaned, sortOrder: current.sortOrder });
        let media = state.media.map((item) => (item.id === next.id ? sanitized : item));
        if (Boolean(sanitized.isHighlight) !== Boolean(current.isHighlight)) {
          const place = state.places.find((p) => p.id === current.placePinId);
          if (place) {
            media = compactTripStory(media, state.places, place.tripId);
          }
        }
        return {
          ...state,
          media,
        };
      }

      // Moving media to another stop still requires that stop to exist and stay under the cap.
      const targetPlace = state.places.find((place) => place.id === next.placePinId);
      if (!targetPlace) return state;
      const targetMedia = getMediaForPlace(state.media, next.placePinId);
      if (targetMedia.length >= MAX_MEDIA_PER_PLACE) return state;

      const remainingSource = renumberItems(
        getMediaForPlace(state.media, current.placePinId).filter((item) => item.id !== next.id),
      );
      const sanitizedMoved = next.unavailable
        ? { ...withoutHighlight(next), unavailable: true }
        : (() => {
            const available = withoutUnavailable(next);
            return available.isHighlight ? available : withoutHighlight(available);
          })();
      const nextTarget = renumberItems([...targetMedia, sanitizedMoved]);
      const others = state.media.filter(
        (item) => item.placePinId !== current.placePinId && item.placePinId !== next.placePinId,
      );
      let media = [...others, ...remainingSource, ...nextTarget];
      if (current.isHighlight || sanitizedMoved.isHighlight) {
        const sourcePlace = state.places.find((place) => place.id === current.placePinId);
        if (sourcePlace) media = compactTripStory(media, state.places, sourcePlace.tripId);
        if (!sourcePlace || sourcePlace.tripId !== targetPlace.tripId) {
          media = compactTripStory(media, state.places, targetPlace.tripId);
        }
      }
      return {
        ...state,
        media,
      };
    }
    case 'REMOVE_MEDIA':
    case 'REMOVE_REJECTED_MEDIA': {
      const target = state.media.find((item) => item.id === action.id);
      if (!target) return state;

      const others = state.media.filter((item) => item.placePinId !== target.placePinId);
      const remainingForPlace = renumberItems(
        getMediaForPlace(state.media, target.placePinId).filter((item) => item.id !== action.id),
      );
      let media = [...others, ...remainingForPlace];
      if (target.isHighlight) {
        const place = state.places.find((p) => p.id === target.placePinId);
        if (place) {
          media = compactTripStory(media, state.places, place.tripId);
        }
      }
      return {
        ...state,
        media,
      };
    }
    case 'REORDER_MEDIA': {
      const placeMedia = getMediaForPlace(state.media, action.placePinId);
      if (placeMedia.length <= 1) return state;

      const ordered = orderItemsByIds(placeMedia, action.orderedIds);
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
    case 'TOGGLE_MEDIA_HIGHLIGHT': {
      const target = state.media.find((item) => item.id === action.id);
      if (!target || target.unavailable) return state;
      const place = state.places.find((p) => p.id === target.placePinId);
      if (!place) return state;

      const currentHighlights = getTripHighlightMedia(state.media, state.places, place.tripId);
      if (target.isHighlight) {
        const remainingIds = currentHighlights
          .filter((item) => item.id !== target.id)
          .map((item) => item.id);
        const mediaWithoutTarget = state.media.map((item) =>
          item.id === target.id ? withoutHighlight(item) : item,
        );
        return {
          ...state,
          media: applyStoryOrder(mediaWithoutTarget, remainingIds),
        };
      }

      const nextIds = [...currentHighlights.map((item) => item.id), target.id];
      return {
        ...state,
        media: applyStoryOrder(state.media, nextIds),
      };
    }
    case 'REORDER_STORY': {
      const currentHighlights = getTripHighlightMedia(state.media, state.places, action.tripId);
      if (currentHighlights.length <= 1) return state;

      const ordered = orderItemsByIds(currentHighlights, action.orderedIds);
      const unchanged = ordered.every(
        (item, index) => item.id === currentHighlights[index].id && item.storyOrder === index,
      );
      if (unchanged) return state;

      return {
        ...state,
        media: applyStoryOrder(
          state.media,
          ordered.map((item) => item.id),
        ),
      };
    }
    case 'IMPORT_SHARED_TRIP': {
      const exists = state.trips.some((trip) => trip.id === action.trip.id);
      const trips = exists
        ? state.trips.map((trip) => (trip.id === action.trip.id ? action.trip : trip))
        : [...state.trips, action.trip];
      const otherPlaces = state.places.filter((place) => place.tripId !== action.trip.id);
      const importedPlaceIds = new Set(action.places.map((place) => place.id));
      const removedPlaceIds = new Set(
        state.places
          .filter((place) => place.tripId === action.trip.id && !importedPlaceIds.has(place.id))
          .map((place) => place.id),
      );
      const places = [...otherPlaces, ...action.places];
      let media =
        removedPlaceIds.size === 0
          ? [...state.media]
          : state.media.filter((item) => !removedPlaceIds.has(item.placePinId));

      if (action.media && action.media.length > 0) {
        const existingById = new Map(media.map((item) => [item.id, item]));
        for (const incoming of action.media) {
          if (!importedPlaceIds.has(incoming.placePinId)) continue;
          const existing = existingById.get(incoming.id);
          if (existing) {
            media = media.map((item) =>
              item.id === incoming.id
                ? {
                    ...incoming,
                    uri: existing.uri,
                    ...(existing.thumbUri ? { thumbUri: existing.thumbUri } : {}),
                  }
                : item,
            );
          } else if (canAddMediaToPlace(media, incoming.placePinId)) {
            media.push(incoming);
            existingById.set(incoming.id, incoming);
          }
        }
      }

      return {
        trips,
        activeTripId: action.trip.id,
        places,
        media,
      };
    }
    case 'CACHE_SHARED_MEDIA': {
      const existing = state.media.find((item) => item.id === action.id);
      if (!existing) return state;
      const nextUri = action.uri ?? existing.uri;
      const nextThumbUri = action.thumbUri ?? existing.thumbUri;
      if (nextUri === existing.uri && nextThumbUri === existing.thumbUri) {
        return state;
      }
      return {
        ...state,
        media: state.media.map((item) =>
          item.id === action.id
            ? {
                ...item,
                uri: nextUri,
                ...(nextThumbUri !== undefined ? { thumbUri: nextThumbUri } : {}),
              }
            : item,
        ),
      };
    }
    case 'APPLY_REMOTE_CHANGES': {
      if (!state.trips.some((trip) => trip.id === action.localTripId)) {
        return state;
      }

      const trips = action.tripUpdate
        ? state.trips.map((trip) =>
            trip.id === action.localTripId
              ? { ...action.tripUpdate!, id: action.localTripId }
              : trip,
          )
        : state.trips;

      const deletePlaceSet = new Set(action.placeDeleteIds);
      const removedPlaceIds = new Set<string>();
      for (const place of state.places) {
        if (place.tripId === action.localTripId && deletePlaceSet.has(place.id)) {
          removedPlaceIds.add(place.id);
        }
      }

      let places =
        removedPlaceIds.size === 0
          ? [...state.places]
          : state.places.filter((place) => !removedPlaceIds.has(place.id));

      for (const upsert of action.placeUpserts) {
        const normalizedPlace: PlacePin = { ...upsert, tripId: action.localTripId };
        const existingIndex = places.findIndex((place) => place.id === normalizedPlace.id);
        if (existingIndex >= 0) {
          places[existingIndex] = normalizedPlace;
        } else {
          places.push(normalizedPlace);
        }
      }

      let media = state.media;
      const deleteMediaSet = new Set(action.mediaDeleteIds ?? []);
      if (removedPlaceIds.size > 0 || deleteMediaSet.size > 0) {
        const affectedPlaceIds = new Set<string>();
        let removedHighlight = false;
        const surviving: MediaItem[] = [];
        for (const item of media) {
          if (removedPlaceIds.has(item.placePinId) || deleteMediaSet.has(item.id)) {
            if (item.isHighlight) removedHighlight = true;
            if (!removedPlaceIds.has(item.placePinId)) {
              affectedPlaceIds.add(item.placePinId);
            }
            continue;
          }
          surviving.push(item);
        }
        if (affectedPlaceIds.size > 0) {
          const untouched = surviving.filter((item) => !affectedPlaceIds.has(item.placePinId));
          const renumbered: MediaItem[] = [];
          for (const placeId of affectedPlaceIds) {
            renumbered.push(...renumberItems(getMediaForPlace(surviving, placeId)));
          }
          media = [...untouched, ...renumbered];
        } else {
          media = surviving;
        }
        if (removedHighlight) {
          media = compactTripStory(media, places, action.localTripId);
        }
      }

      if (action.mediaMetaUpdates && action.mediaMetaUpdates.length > 0) {
        const metaById = new Map(action.mediaMetaUpdates.map((entry) => [entry.id, entry]));
        media = media.map((item) => {
          const meta = metaById.get(item.id);
          if (!meta) return item;
          return {
            ...item,
            ...(meta.updatedAt !== undefined ? { updatedAt: meta.updatedAt } : {}),
            ...(meta.updatedBy !== undefined ? { updatedBy: meta.updatedBy } : {}),
          };
        });
      }

      if (action.mediaUpserts && action.mediaUpserts.length > 0) {
        const placeIdsForTrip = new Set(
          places.filter((place) => place.tripId === action.localTripId).map((place) => place.id),
        );
        const affectedPlaceIds = new Set<string>();
        for (const incoming of action.mediaUpserts) {
          if (!placeIdsForTrip.has(incoming.placePinId)) continue;
          const existingIndex = media.findIndex((item) => item.id === incoming.id);
          if (existingIndex >= 0) {
            const existing = media[existingIndex];
            const merged: MediaItem = {
              ...existing,
              placePinId: incoming.placePinId,
              sortOrder: incoming.sortOrder,
              ...(incoming.caption !== undefined ? { caption: incoming.caption } : {}),
              ...(incoming.isHighlight !== undefined ? { isHighlight: incoming.isHighlight } : {}),
              ...(incoming.storyOrder !== undefined ? { storyOrder: incoming.storyOrder } : {}),
              ...(incoming.updatedAt !== undefined ? { updatedAt: incoming.updatedAt } : {}),
              ...(incoming.updatedBy !== undefined ? { updatedBy: incoming.updatedBy } : {}),
            };
            media = media.map((item, idx) => (idx === existingIndex ? merged : item));
            affectedPlaceIds.add(incoming.placePinId);
            if (existing.placePinId !== incoming.placePinId) {
              affectedPlaceIds.add(existing.placePinId);
            }
          } else if (canAddMediaToPlace(media, incoming.placePinId)) {
            media = [...media, incoming];
            affectedPlaceIds.add(incoming.placePinId);
          }
        }
        if (affectedPlaceIds.size > 0) {
          const untouched = media.filter((item) => !affectedPlaceIds.has(item.placePinId));
          const renumbered: MediaItem[] = [];
          for (const placeId of affectedPlaceIds) {
            renumbered.push(...renumberItems(getMediaForPlace(media, placeId)));
          }
          media = [...untouched, ...renumbered];
        }
      }

      return {
        ...state,
        trips,
        places,
        media,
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

function sanitizeSyncMeta<T extends { updatedAt?: unknown; updatedBy?: unknown }>(entity: T): T {
  const hasUpdatedAt = 'updatedAt' in entity;
  const hasUpdatedBy = 'updatedBy' in entity;
  if (!hasUpdatedAt && !hasUpdatedBy) return entity;

  const validAt =
    typeof entity.updatedAt === 'string' && entity.updatedAt.trim().length > 0
      ? entity.updatedAt
      : undefined;
  const validBy =
    typeof entity.updatedBy === 'string' && entity.updatedBy.trim().length > 0
      ? entity.updatedBy
      : undefined;

  if (validAt === entity.updatedAt && validBy === entity.updatedBy) {
    return entity;
  }
  const { updatedAt: _at, updatedBy: _by, ...rest } = entity;
  return {
    ...rest,
    ...(validAt !== undefined ? { updatedAt: validAt } : {}),
    ...(validBy !== undefined ? { updatedBy: validBy } : {}),
  } as T;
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
    (item.thumbUri === undefined || typeof item.thumbUri === 'string') &&
    typeof item.createdAt === 'string' &&
    (item.caption === undefined || typeof item.caption === 'string') &&
    typeof item.sortOrder === 'number' &&
    Number.isFinite(item.sortOrder) &&
    (item.isHighlight === undefined || typeof item.isHighlight === 'boolean') &&
    (item.storyOrder === undefined ||
      (typeof item.storyOrder === 'number' &&
        Number.isFinite(item.storyOrder) &&
        item.storyOrder >= 0)) &&
    (item.unavailable === undefined || typeof item.unavailable === 'boolean')
  );
}

function normalizeMedia(rawMedia: unknown): MediaItem[] {
  if (!Array.isArray(rawMedia)) return [];

  const seenIds = new Set<string>();
  const byPlace = new Map<string, MediaItem[]>();

  for (const entry of rawMedia) {
    if (!isMediaItem(entry) || seenIds.has(entry.id)) continue;
    seenIds.add(entry.id);
    const cleanedMeta = sanitizeSyncMeta(entry);
    const migratedUri = migrateLegacyAbsoluteMediaUri(cleanedMeta.uri);
    const migratedThumbUri =
      cleanedMeta.thumbUri !== undefined
        ? migrateLegacyAbsoluteMediaUri(cleanedMeta.thumbUri)
        : undefined;
    const migrated =
      migratedUri === cleanedMeta.uri && migratedThumbUri === cleanedMeta.thumbUri
        ? cleanedMeta
        : {
            ...cleanedMeta,
            uri: migratedUri,
            ...(migratedThumbUri !== undefined ? { thumbUri: migratedThumbUri } : {}),
          };
    const unavailable = migrated.unavailable === true || isEphemeralBlobUri(migrated.uri);
    const sanitized = unavailable
      ? { ...withoutHighlight(migrated), unavailable: true }
      : (() => {
          const available = withoutUnavailable(migrated);
          return available.isHighlight ? available : withoutHighlight(available);
        })();
    const list = byPlace.get(sanitized.placePinId);
    if (list) list.push(sanitized);
    else byPlace.set(sanitized.placePinId, [sanitized]);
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
      trips: [sanitizeSyncMeta(withoutEmojiPrefix(parsed.trip))],
      activeTripId: parsed.trip.id,
      places: (parsed.places as PlacePin[]).map(sanitizeSyncMeta),
      media: normalizeMedia(parsed.media),
    };
  }

  // v1 (unversioned or schemaVersion: 1) and v2+ ({ schemaVersion, trips, activeTripId, places, media })
  if (Array.isArray(parsed.trips) && parsed.trips.every(isTrip)) {
    const trips = parsed.trips.map((trip) => sanitizeSyncMeta(withoutEmojiPrefix(trip)));
    const activeTripId =
      typeof parsed.activeTripId === 'string' &&
      trips.some((trip) => trip.id === parsed.activeTripId)
        ? parsed.activeTripId
        : (trips[0]?.id ?? null);

    return {
      trips,
      activeTripId,
      places: (parsed.places as PlacePin[]).map(sanitizeSyncMeta),
      media: normalizeMedia(parsed.media),
    };
  }

  return null;
}
