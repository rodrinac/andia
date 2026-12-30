import type {
  PendingSyncChange,
  SharedTripLinkRecord,
  SyncEntityKind,
} from '../store/sharing-state.ts';
import type { TripAction, TripState } from '../store/trip-state.ts';
import type { MediaItem, PlacePin, Trip } from '../types/trip.ts';
import { isSharedMediaUri } from './media-storage.ts';
import {
  parseRemoteMediaEntity,
  parseRemotePlaceEntity,
  parseRemoteTripEntity,
  sanitizeEntityId,
  serializePhotoEntityData,
  serializePlaceEntityData,
  serializeTripEntityData,
  type SharedChangePayload,
  type SharedEntity,
} from './shared-trip-api.ts';

export const SYNC_POLL_INTERVAL_MS = 45_000;
export const SYNC_DEBOUNCE_MS = 600;
export const SYNC_BACKOFF_BASE_MS = 15_000;
export const SYNC_BACKOFF_MAX_MS = 300_000;
export const MAX_PULL_PAGES_PER_CYCLE = 20;

export type QueuedChangeRef = {
  kind: SyncEntityKind;
  id: string;
  deleted?: boolean;
};

export type RemoteMergePayload = {
  type: 'APPLY_REMOTE_CHANGES';
  localTripId: string;
  tripUpdate?: Trip;
  placeUpserts: PlacePin[];
  placeDeleteIds: string[];
  mediaUpserts?: MediaItem[];
  mediaMetaUpdates?: Array<{ id: string; updatedAt?: string; updatedBy?: string }>;
  mediaDeleteIds?: string[];
};

/**
 * Returns local available photos belonging to `record.localTripId` that have not
 * yet been uploaded to R2 (excludes videos, unavailable items, and remote placeholders).
 */
export function findUnuploadedSharedPhotos(
  record: SharedTripLinkRecord,
  tripState: TripState,
): MediaItem[] {
  const uploaded = new Set(record.uploadedMediaIds ?? []);
  const tripPlaceIds = new Set(
    tripState.places
      .filter((place) => place.tripId === record.localTripId)
      .map((place) => place.id),
  );
  return tripState.media.filter(
    (item) =>
      item.type === 'photo' &&
      !item.unavailable &&
      !isSharedMediaUri(item.uri) &&
      tripPlaceIds.has(item.placePinId) &&
      !uploaded.has(item.id),
  );
}

export function computeBackoffMs(failureCount: number): number {
  if (failureCount <= 0) return SYNC_BACKOFF_BASE_MS;
  return Math.min(SYNC_BACKOFF_MAX_MS, SYNC_BACKOFF_BASE_MS * 2 ** (failureCount - 1));
}

function addQueuedChange(
  target: Record<string, QueuedChangeRef[]>,
  localTripId: string,
  change: QueuedChangeRef,
): void {
  const existing = target[localTripId];
  if (existing) {
    existing.push(change);
  } else {
    target[localTripId] = [change];
  }
}

function areSerializedEqual(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Computes which shared-trip entities changed as a result of local user actions.
 * Unshared trips and non-local actions (load, import, remote apply) produce `{}`.
 */
export function diffTripStateForSync(
  prevState: TripState,
  nextState: TripState,
  actions: readonly TripAction[],
  sharedLocalTripIds: ReadonlySet<string>,
): Record<string, QueuedChangeRef[]> {
  if (sharedLocalTripIds.size === 0 || actions.length === 0) {
    return {};
  }

  const hasTripAction = actions.some((action) => action.type === 'UPDATE_TRIP');
  const hasPlaceAction = actions.some(
    (action) =>
      action.type === 'ADD_PLACE' ||
      action.type === 'UPDATE_PLACE' ||
      action.type === 'MOVE_PLACE' ||
      action.type === 'DELETE_PLACE',
  );
  const hasMediaAction = actions.some(
    (action) =>
      action.type === 'ADD_MEDIA' ||
      action.type === 'UPDATE_MEDIA' ||
      action.type === 'REMOVE_MEDIA' ||
      action.type === 'REORDER_MEDIA' ||
      action.type === 'TOGGLE_MEDIA_HIGHLIGHT' ||
      action.type === 'REORDER_STORY',
  );

  if (!hasTripAction && !hasPlaceAction && !hasMediaAction) {
    return {};
  }

  const queued: Record<string, QueuedChangeRef[]> = {};

  if (hasTripAction) {
    const prevTripsById = new Map(prevState.trips.map((trip) => [trip.id, trip]));
    for (const nextTrip of nextState.trips) {
      if (!sharedLocalTripIds.has(nextTrip.id)) continue;
      const prevTrip = prevTripsById.get(nextTrip.id);
      if (
        !prevTrip ||
        !areSerializedEqual(serializeTripEntityData(prevTrip), serializeTripEntityData(nextTrip))
      ) {
        addQueuedChange(queued, nextTrip.id, { kind: 'trip', id: nextTrip.id });
      }
    }
  }

  if (hasPlaceAction) {
    const prevPlacesById = new Map(prevState.places.map((place) => [place.id, place]));
    const nextPlacesById = new Map(nextState.places.map((place) => [place.id, place]));

    for (const prevPlace of prevState.places) {
      if (!sharedLocalTripIds.has(prevPlace.tripId)) continue;
      if (!nextPlacesById.has(prevPlace.id)) {
        addQueuedChange(queued, prevPlace.tripId, {
          kind: 'place',
          id: prevPlace.id,
          deleted: true,
        });
      }
    }

    for (const nextPlace of nextState.places) {
      if (!sharedLocalTripIds.has(nextPlace.tripId)) continue;
      const prevPlace = prevPlacesById.get(nextPlace.id);
      if (
        !prevPlace ||
        !areSerializedEqual(
          serializePlaceEntityData(prevPlace, prevPlace.tripId),
          serializePlaceEntityData(nextPlace, nextPlace.tripId),
        )
      ) {
        addQueuedChange(queued, nextPlace.tripId, { kind: 'place', id: nextPlace.id });
      }
    }
  }

  if (hasMediaAction) {
    const placeToTrip = new Map<string, string>();
    for (const place of prevState.places) {
      placeToTrip.set(place.id, place.tripId);
    }
    for (const place of nextState.places) {
      placeToTrip.set(place.id, place.tripId);
    }

    const prevMediaById = new Map<string, MediaItem>(
      prevState.media.map((item) => [item.id, item]),
    );
    const nextMediaById = new Map<string, MediaItem>(
      nextState.media.map((item) => [item.id, item]),
    );

    for (const prevItem of prevState.media) {
      if (prevItem.type !== 'photo' || prevItem.unavailable) continue;
      const tripId = placeToTrip.get(prevItem.placePinId);
      if (!tripId || !sharedLocalTripIds.has(tripId)) continue;
      const nextItem = nextMediaById.get(prevItem.id);
      if (!nextItem || nextItem.unavailable) {
        addQueuedChange(queued, tripId, { kind: 'media', id: prevItem.id, deleted: true });
      }
    }

    for (const nextItem of nextState.media) {
      if (nextItem.type !== 'photo' || nextItem.unavailable) continue;
      const tripId = placeToTrip.get(nextItem.placePinId);
      if (!tripId || !sharedLocalTripIds.has(tripId)) continue;
      const prevItem = prevMediaById.get(nextItem.id);
      if (
        !prevItem ||
        prevItem.unavailable ||
        !areSerializedEqual(
          serializePhotoEntityData(prevItem, prevItem.placePinId),
          serializePhotoEntityData(nextItem, nextItem.placePinId),
        )
      ) {
        addQueuedChange(queued, tripId, { kind: 'media', id: nextItem.id });
      }
    }
  }

  return queued;
}

export function buildPushBatchFromPending(
  record: SharedTripLinkRecord,
  tripState: TripState,
  pending: readonly PendingSyncChange[] = record.pendingChanges ?? [],
): SharedChangePayload[] {
  const remoteTripEntityId =
    record.remoteTripEntityId ?? sanitizeEntityId(record.localTripId, 'trip-1');
  const trip = tripState.trips.find((item) => item.id === record.localTripId);
  const placesById = new Map(
    tripState.places
      .filter((place) => place.tripId === record.localTripId)
      .map((place) => [place.id, place]),
  );
  const mediaById = new Map(tripState.media.map((item) => [item.id, item]));
  const uploadedIds = new Set(record.uploadedMediaIds ?? []);

  const payloads: SharedChangePayload[] = [];
  for (const entry of pending) {
    if (entry.kind === 'trip') {
      if (entry.deleted || !trip) {
        continue;
      }
      payloads.push({
        kind: 'trip',
        id: remoteTripEntityId,
        data: serializeTripEntityData(trip),
      });
      continue;
    }

    if (entry.kind === 'place') {
      const entityId = sanitizeEntityId(entry.id, entry.id);
      const place = placesById.get(entry.id);
      if (entry.deleted || !place) {
        payloads.push({ kind: 'place', id: entityId, deleted: true });
      } else {
        payloads.push({
          kind: 'place',
          id: entityId,
          data: serializePlaceEntityData(place, remoteTripEntityId),
        });
      }
      continue;
    }

    const mediaEntityId = sanitizeEntityId(entry.id, entry.id);
    const mediaItem = mediaById.get(entry.id);
    if (
      entry.deleted ||
      !mediaItem ||
      mediaItem.type !== 'photo' ||
      mediaItem.unavailable ||
      !placesById.has(mediaItem.placePinId)
    ) {
      payloads.push({ kind: 'media', id: mediaEntityId, deleted: true });
    } else if (uploadedIds.has(mediaItem.id) || isSharedMediaUri(mediaItem.uri)) {
      // Wait until the R2 photo blob finishes uploading before publishing metadata.
      payloads.push({
        kind: 'media',
        id: mediaEntityId,
        data: serializePhotoEntityData(
          mediaItem,
          sanitizeEntityId(mediaItem.placePinId, mediaItem.placePinId),
        ),
      });
    }
  }

  return payloads;
}

/**
 * Translates server entities (either pulled changes or pushed confirmations) into
 * an `APPLY_REMOTE_CHANGES` reducer action while skipping any entity that still
 * has a newer unacknowledged local edit in `pendingChanges`.
 */
export function buildRemoteMergeAction(
  localTripId: string,
  remoteTripEntityId: string | undefined,
  remoteChanges: readonly SharedEntity[],
  pendingChanges: readonly PendingSyncChange[],
): RemoteMergePayload | null {
  if (remoteChanges.length === 0) return null;

  const pendingKeys = new Set<string>();
  for (const entry of pendingChanges) {
    if (entry.kind === 'trip') {
      pendingKeys.add(`trip:${localTripId}`);
      if (remoteTripEntityId) {
        pendingKeys.add(`trip:${remoteTripEntityId}`);
      }
    } else {
      pendingKeys.add(`${entry.kind}:${entry.id}`);
      pendingKeys.add(`${entry.kind}:${sanitizeEntityId(entry.id, entry.id)}`);
    }
  }

  let tripUpdate: Trip | undefined;
  const placeUpserts: PlacePin[] = [];
  const placeDeleteIds: string[] = [];
  const mediaUpserts: MediaItem[] = [];
  const mediaMetaUpdates: Array<{ id: string; updatedAt?: string; updatedBy?: string }> = [];
  const mediaDeleteIds: string[] = [];

  for (const entity of remoteChanges) {
    if (pendingKeys.has(`${entity.kind}:${entity.id}`)) {
      continue;
    }

    if (entity.kind === 'trip') {
      const parsedTrip = parseRemoteTripEntity(entity, localTripId);
      if (parsedTrip) {
        tripUpdate = parsedTrip;
      }
      continue;
    }

    if (entity.kind === 'place') {
      if (entity.deleted) {
        placeDeleteIds.push(entity.id);
      } else {
        const parsedPlace = parseRemotePlaceEntity(entity, localTripId);
        if (parsedPlace) {
          placeUpserts.push(parsedPlace);
        }
      }
      continue;
    }

    if (entity.deleted) {
      mediaDeleteIds.push(entity.id);
    } else {
      const parsedMedia = parseRemoteMediaEntity(entity, localTripId);
      if (parsedMedia) {
        mediaUpserts.push(parsedMedia);
      } else {
        mediaMetaUpdates.push({
          id: entity.id,
          ...(entity.updatedAt ? { updatedAt: entity.updatedAt } : {}),
          ...(entity.updatedBy ? { updatedBy: entity.updatedBy } : {}),
        });
      }
    }
  }

  if (
    !tripUpdate &&
    placeUpserts.length === 0 &&
    placeDeleteIds.length === 0 &&
    mediaUpserts.length === 0 &&
    mediaMetaUpdates.length === 0 &&
    mediaDeleteIds.length === 0
  ) {
    return null;
  }

  return {
    type: 'APPLY_REMOTE_CHANGES',
    localTripId,
    ...(tripUpdate ? { tripUpdate } : {}),
    placeUpserts,
    placeDeleteIds,
    ...(mediaUpserts.length > 0 ? { mediaUpserts } : {}),
    ...(mediaMetaUpdates.length > 0 ? { mediaMetaUpdates } : {}),
    ...(mediaDeleteIds.length > 0 ? { mediaDeleteIds } : {}),
  };
}
