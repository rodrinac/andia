import type {
  Coordinates,
  MediaItem,
  PlaceCategory,
  PlacePin,
  PlaceStatus,
  Trip,
} from '../types/trip.ts';
import { AndiaApiError, requestJson } from './andia-api.ts';
import { buildSharedMediaUri } from './media-storage.ts';

export type SharedRole = 'owner' | 'editor' | 'viewer';
export type SharedEntityKind = 'trip' | 'place' | 'media';

export type SharedEntity = {
  kind: SharedEntityKind;
  id: string;
  rev: number;
  data: Record<string, unknown> | null;
  deleted: boolean;
  updatedBy: string | null;
  updatedAt: string;
};

export type SharedChangePayload = {
  kind: SharedEntityKind;
  id: string;
  deleted?: boolean;
  data?: Record<string, unknown> | null;
};

export type SharedTripCreateResponse = {
  tripId: string;
  shareToken: string;
  ownerToken: string;
  rev: number;
};

export type SharedTripSnapshotResponse = {
  tripId: string;
  role: SharedRole;
  rev: number;
  mediaBytes: number;
  mediaQuotaBytes: number;
  hasActiveShareLink: boolean;
  entities: SharedEntity[];
};

export type SharedChangesResponse = {
  tripId: string;
  rev: number;
  since: number;
  nextSince: number;
  hasMore: boolean;
  mediaBytes: number;
  changes: SharedEntity[];
};

export type SharedPushResponse = {
  tripId: string;
  rev: number;
  mediaBytes: number;
  entities: SharedEntity[];
};

export type SharedTripPreview = {
  tripId: string;
  role: SharedRole;
  rev: number;
  trip: Trip;
  places: PlacePin[];
  media: MediaItem[];
  stopCount: number;
  photoCount: number;
};

export type SharedMediaUploadResponse = {
  mediaId: string;
  variant: 'original' | 'thumb';
  bytes: number;
  tripMediaBytes: number;
  tripMediaQuotaBytes: number;
};

export type SharedMediaUrlsResponse = {
  expiresAt: string;
  urls: Record<string, { originalUrl: string | null; thumbUrl: string | null }>;
};

type ApiOptions = {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
};

const VALID_CATEGORIES = new Set<PlaceCategory>([
  'attraction',
  'hostel',
  'food',
  'transit',
  'photo-spot',
  'tip',
]);
const VALID_STATUSES = new Set<PlaceStatus>(['planned', 'visited', 'skipped']);
const MAX_MEDIA_PER_STOP = 4;

export const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

export function isValidShareToken(value: string): boolean {
  return SHARE_TOKEN_PATTERN.test(value);
}

export function sanitizeEntityId(rawId: string, fallbackPrefix: string): string {
  const cleaned = rawId.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 80);
  return cleaned.length > 0 ? cleaned : fallbackPrefix;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function isCoordinates(value: unknown): value is Coordinates {
  if (!isPlainObject(value)) return false;
  return (
    typeof value.latitude === 'number' &&
    Number.isFinite(value.latitude) &&
    typeof value.longitude === 'number' &&
    Number.isFinite(value.longitude)
  );
}

function sanitizeDestinationCenters(raw: unknown): Record<string, Coordinates> | undefined {
  if (!isPlainObject(raw)) return undefined;
  const result: Record<string, Coordinates> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (isCoordinates(value)) {
      result[key] = { latitude: value.latitude, longitude: value.longitude };
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export function serializeTripEntityData(trip: Trip): Record<string, unknown> {
  return {
    title: trip.title,
    ...(trip.emoji ? { emoji: trip.emoji } : {}),
    startDate: trip.startDate,
    endDate: trip.endDate,
    destinations: trip.destinations,
    ...(trip.destinationCenters ? { destinationCenters: trip.destinationCenters } : {}),
  };
}

export function serializePlaceEntityData(
  place: PlacePin,
  tripEntityId: string,
): Record<string, unknown> {
  return {
    tripId: tripEntityId,
    title: place.title,
    city: place.city,
    ...(place.coordinates ? { coordinates: place.coordinates } : {}),
    category: place.category,
    date: place.date,
    ...(place.startTime ? { startTime: place.startTime } : {}),
    ...(place.endTime ? { endTime: place.endTime } : {}),
    sequenceOrder: place.sequenceOrder,
    status: place.status,
    ...(place.notes ? { notes: place.notes } : {}),
    ...(place.tips ? { tips: place.tips } : {}),
    ...(place.reservationInfo ? { reservationInfo: place.reservationInfo } : {}),
    ...(place.externalLink ? { externalLink: place.externalLink } : {}),
  };
}

export function serializePhotoEntityData(
  item: MediaItem,
  mappedPlaceId: string,
): Record<string, unknown> {
  return {
    placeId: mappedPlaceId,
    placePinId: mappedPlaceId,
    type: 'photo',
    createdAt: item.createdAt,
    sortOrder: item.sortOrder,
    ...(item.caption ? { caption: item.caption } : {}),
    ...(item.isHighlight ? { isHighlight: true } : {}),
    ...(typeof item.storyOrder === 'number' ? { storyOrder: item.storyOrder } : {}),
  };
}

export function parseRemoteTripEntity(entity: SharedEntity, targetLocalId?: string): Trip | null {
  if (entity.kind !== 'trip' || entity.deleted || !isPlainObject(entity.data)) {
    return null;
  }
  const tripData = entity.data;
  const title = typeof tripData.title === 'string' ? tripData.title.trim() : '';
  const startDate = typeof tripData.startDate === 'string' ? tripData.startDate.trim() : '';
  const endDate = typeof tripData.endDate === 'string' ? tripData.endDate.trim() : '';
  if (!title || !startDate || !endDate) {
    return null;
  }

  const destinations = Array.isArray(tripData.destinations)
    ? tripData.destinations.filter(
        (entry): entry is string => typeof entry === 'string' && entry.trim().length > 0,
      )
    : [];
  const emoji =
    typeof tripData.emoji === 'string' && tripData.emoji.trim().length > 0
      ? tripData.emoji.trim()
      : undefined;
  const destinationCenters = sanitizeDestinationCenters(tripData.destinationCenters);

  return {
    id: targetLocalId ?? entity.id,
    title,
    ...(emoji ? { emoji } : {}),
    startDate,
    endDate,
    destinations,
    ...(destinationCenters ? { destinationCenters } : {}),
    ...(entity.updatedAt ? { updatedAt: entity.updatedAt } : {}),
    ...(entity.updatedBy ? { updatedBy: entity.updatedBy } : {}),
  };
}

export function parseRemotePlaceEntity(
  entity: SharedEntity,
  localTripId: string,
  fallbackSequence = 0,
): PlacePin | null {
  if (entity.kind !== 'place' || entity.deleted || !isPlainObject(entity.data)) {
    return null;
  }
  const data = entity.data;
  const placeTitle = typeof data.title === 'string' ? data.title.trim() : '';
  const date = typeof data.date === 'string' ? data.date.trim() : '';
  if (!placeTitle || !date) {
    return null;
  }

  const categoryRaw = typeof data.category === 'string' ? data.category : 'attraction';
  const category: PlaceCategory = VALID_CATEGORIES.has(categoryRaw as PlaceCategory)
    ? (categoryRaw as PlaceCategory)
    : 'attraction';
  const statusRaw = typeof data.status === 'string' ? data.status : 'planned';
  const status: PlaceStatus = VALID_STATUSES.has(statusRaw as PlaceStatus)
    ? (statusRaw as PlaceStatus)
    : 'planned';

  return {
    id: entity.id,
    tripId: localTripId,
    title: placeTitle,
    city: typeof data.city === 'string' ? data.city : '',
    ...(isCoordinates(data.coordinates)
      ? {
          coordinates: {
            latitude: data.coordinates.latitude,
            longitude: data.coordinates.longitude,
          },
        }
      : {}),
    category,
    date,
    ...(typeof data.startTime === 'string' ? { startTime: data.startTime } : {}),
    ...(typeof data.endTime === 'string' ? { endTime: data.endTime } : {}),
    sequenceOrder:
      typeof data.sequenceOrder === 'number' && Number.isFinite(data.sequenceOrder)
        ? data.sequenceOrder
        : fallbackSequence,
    status,
    ...(typeof data.notes === 'string' ? { notes: data.notes } : {}),
    ...(typeof data.tips === 'string' ? { tips: data.tips } : {}),
    ...(typeof data.reservationInfo === 'string' ? { reservationInfo: data.reservationInfo } : {}),
    ...(typeof data.externalLink === 'string' ? { externalLink: data.externalLink } : {}),
    ...(entity.updatedAt ? { updatedAt: entity.updatedAt } : {}),
    ...(entity.updatedBy ? { updatedBy: entity.updatedBy } : {}),
  };
}

export function parseRemoteMediaEntity(
  entity: SharedEntity,
  localTripId: string,
  fallbackSortOrder = 0,
): MediaItem | null {
  if (entity.kind !== 'media' || entity.deleted || !isPlainObject(entity.data)) {
    return null;
  }
  const data = entity.data;
  const placePinId =
    typeof data.placeId === 'string' && data.placeId.trim().length > 0
      ? data.placeId.trim()
      : typeof data.placePinId === 'string' && data.placePinId.trim().length > 0
        ? data.placePinId.trim()
        : '';
  if (!placePinId) return null;

  return {
    id: entity.id,
    placePinId,
    type: 'photo',
    uri: buildSharedMediaUri(localTripId, entity.id),
    createdAt:
      typeof data.createdAt === 'string' && data.createdAt.trim().length > 0
        ? data.createdAt
        : entity.updatedAt,
    sortOrder:
      typeof data.sortOrder === 'number' && Number.isFinite(data.sortOrder)
        ? data.sortOrder
        : fallbackSortOrder,
    ...(typeof data.caption === 'string' && data.caption.length > 0
      ? { caption: data.caption }
      : {}),
    ...(data.isHighlight === true ? { isHighlight: true } : {}),
    ...(typeof data.storyOrder === 'number' &&
    Number.isFinite(data.storyOrder) &&
    data.storyOrder >= 0
      ? { storyOrder: data.storyOrder }
      : {}),
    ...(entity.updatedAt ? { updatedAt: entity.updatedAt } : {}),
    ...(entity.updatedBy ? { updatedBy: entity.updatedBy } : {}),
  };
}

/**
 * Serializes local trip, stops, and photo metadata (excluding local URIs, videos,
 * unavailable items, and any local tokens) for `POST /api/shared`.
 */
export function buildInitialSharedEntities(
  trip: Trip,
  places: readonly PlacePin[],
  media: readonly MediaItem[],
): Array<{ kind: SharedEntityKind; id: string; data: Record<string, unknown> }> {
  const tripEntityId = sanitizeEntityId(trip.id, 'trip-1');
  const placeIdMap = new Map<string, string>();
  const entities: Array<{ kind: SharedEntityKind; id: string; data: Record<string, unknown> }> = [
    {
      kind: 'trip',
      id: tripEntityId,
      data: serializeTripEntityData(trip),
    },
  ];

  const tripPlaces = places.filter((place) => place.tripId === trip.id);
  for (let i = 0; i < tripPlaces.length; i += 1) {
    const place = tripPlaces[i];
    const entityId = sanitizeEntityId(place.id, `place-${i + 1}`);
    placeIdMap.set(place.id, entityId);
    entities.push({
      kind: 'place',
      id: entityId,
      data: serializePlaceEntityData(place, tripEntityId),
    });
  }

  const countByPlace = new Map<string, number>();
  for (let i = 0; i < media.length; i += 1) {
    const item = media[i];
    if (item.type !== 'photo' || item.unavailable) continue;
    const mappedPlaceId = placeIdMap.get(item.placePinId);
    if (!mappedPlaceId) continue;

    const count = countByPlace.get(mappedPlaceId) ?? 0;
    if (count >= MAX_MEDIA_PER_STOP) continue;
    countByPlace.set(mappedPlaceId, count + 1);

    entities.push({
      kind: 'media',
      id: sanitizeEntityId(item.id, `media-${i + 1}`),
      data: serializePhotoEntityData(item, mappedPlaceId),
    });
  }

  return entities;
}

export function parseSharedTripPreview(
  snapshot: SharedTripSnapshotResponse,
): SharedTripPreview | null {
  const tripEntity = snapshot.entities.find((entry) => entry.kind === 'trip' && !entry.deleted);
  if (!tripEntity) return null;

  const trip = parseRemoteTripEntity(tripEntity);
  if (!trip) return null;

  const places: PlacePin[] = [];
  for (const entity of snapshot.entities) {
    const parsed = parseRemotePlaceEntity(entity, trip.id, places.length);
    if (parsed) {
      places.push(parsed);
    }
  }

  const media: MediaItem[] = [];
  for (const entity of snapshot.entities) {
    const parsed = parseRemoteMediaEntity(entity, trip.id, media.length);
    if (parsed) {
      media.push(parsed);
    }
  }

  return {
    tripId: snapshot.tripId,
    role: snapshot.role,
    rev: snapshot.rev,
    trip,
    places,
    media,
    stopCount: places.length,
    photoCount: media.length,
  };
}

function bearerAuthHeader(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` };
}

export async function createSharedTrip(
  input: {
    trip: Trip;
    places: readonly PlacePin[];
    media: readonly MediaItem[];
    author?: string;
  },
  options: ApiOptions = {},
): Promise<SharedTripCreateResponse> {
  const entities = buildInitialSharedEntities(input.trip, input.places, input.media);
  const author = input.author?.trim();
  const payload = await requestJson<Partial<SharedTripCreateResponse>>(
    '/shared',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(author ? { author } : {}),
        entities,
      }),
      signal: options.signal,
    },
    options,
  );

  if (
    typeof payload?.tripId !== 'string' ||
    typeof payload?.shareToken !== 'string' ||
    typeof payload?.ownerToken !== 'string' ||
    typeof payload?.rev !== 'number'
  ) {
    throw new AndiaApiError('Sharing service returned an incomplete response.', 502);
  }

  return {
    tripId: payload.tripId,
    shareToken: payload.shareToken,
    ownerToken: payload.ownerToken,
    rev: payload.rev,
  };
}

export async function fetchSharedTripSnapshot(
  token: string,
  options: ApiOptions = {},
): Promise<SharedTripSnapshotResponse> {
  const payload = await requestJson<Partial<SharedTripSnapshotResponse>>(
    '/shared',
    {
      method: 'GET',
      headers: bearerAuthHeader(token),
      signal: options.signal,
    },
    options,
  );

  if (
    typeof payload?.tripId !== 'string' ||
    (payload.role !== 'owner' && payload.role !== 'editor' && payload.role !== 'viewer') ||
    typeof payload.rev !== 'number' ||
    !Array.isArray(payload.entities)
  ) {
    throw new AndiaApiError('Shared trip response was incomplete.', 502);
  }

  return {
    tripId: payload.tripId,
    role: payload.role,
    rev: payload.rev,
    mediaBytes: typeof payload.mediaBytes === 'number' ? payload.mediaBytes : 0,
    mediaQuotaBytes:
      typeof payload.mediaQuotaBytes === 'number' ? payload.mediaQuotaBytes : 200 * 1024 * 1024,
    hasActiveShareLink: Boolean(payload.hasActiveShareLink),
    entities: payload.entities as SharedEntity[],
  };
}

export async function fetchSharedTripChanges(
  token: string,
  params: { since: number; limit?: number },
  options: ApiOptions = {},
): Promise<SharedChangesResponse> {
  const search = new URLSearchParams({ since: String(Math.max(0, Math.floor(params.since))) });
  if (typeof params.limit === 'number' && Number.isFinite(params.limit)) {
    search.set('limit', String(Math.max(1, Math.min(200, Math.floor(params.limit)))));
  }

  const payload = await requestJson<Partial<SharedChangesResponse>>(
    `/shared/changes?${search.toString()}`,
    {
      method: 'GET',
      headers: bearerAuthHeader(token),
      signal: options.signal,
    },
    options,
  );

  if (
    typeof payload?.tripId !== 'string' ||
    typeof payload.rev !== 'number' ||
    typeof payload.nextSince !== 'number' ||
    typeof payload.hasMore !== 'boolean' ||
    !Array.isArray(payload.changes)
  ) {
    throw new AndiaApiError('Shared trip changes response was incomplete.', 502);
  }

  return {
    tripId: payload.tripId,
    rev: payload.rev,
    since: typeof payload.since === 'number' ? payload.since : params.since,
    nextSince: payload.nextSince,
    hasMore: payload.hasMore,
    mediaBytes: typeof payload.mediaBytes === 'number' ? payload.mediaBytes : 0,
    changes: payload.changes as SharedEntity[],
  };
}

export async function pushSharedTripChanges(
  token: string,
  input: {
    author?: string;
    changes: SharedChangePayload[];
  },
  options: ApiOptions = {},
): Promise<SharedPushResponse> {
  const author = input.author?.trim();
  const payload = await requestJson<Partial<SharedPushResponse>>(
    '/shared/changes',
    {
      method: 'POST',
      headers: {
        ...bearerAuthHeader(token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...(author ? { author } : {}),
        changes: input.changes,
      }),
      signal: options.signal,
    },
    options,
  );

  if (
    typeof payload?.tripId !== 'string' ||
    typeof payload.rev !== 'number' ||
    !Array.isArray(payload.entities)
  ) {
    throw new AndiaApiError('Shared trip sync response was incomplete.', 502);
  }

  return {
    tripId: payload.tripId,
    rev: payload.rev,
    mediaBytes: typeof payload.mediaBytes === 'number' ? payload.mediaBytes : 0,
    entities: payload.entities as SharedEntity[],
  };
}

export async function rotateSharedTripLink(
  ownerToken: string,
  options: ApiOptions = {},
): Promise<{ tripId: string; shareToken: string }> {
  const payload = await requestJson<{ tripId?: unknown; shareToken?: unknown }>(
    '/shared/links/rotate',
    {
      method: 'POST',
      headers: bearerAuthHeader(ownerToken),
      signal: options.signal,
    },
    options,
  );

  if (typeof payload?.tripId !== 'string' || typeof payload?.shareToken !== 'string') {
    throw new AndiaApiError('Unable to regenerate share link. Please try again.', 502);
  }

  return { tripId: payload.tripId, shareToken: payload.shareToken };
}

export async function revokeSharedTripLinks(
  ownerToken: string,
  options: ApiOptions = {},
): Promise<{ tripId: string; revoked: boolean }> {
  const payload = await requestJson<{ tripId?: unknown; revoked?: unknown }>(
    '/shared/links',
    {
      method: 'DELETE',
      headers: bearerAuthHeader(ownerToken),
      signal: options.signal,
    },
    options,
  );

  if (typeof payload?.tripId !== 'string') {
    throw new AndiaApiError('Unable to revoke share links. Please try again.', 502);
  }

  return { tripId: payload.tripId, revoked: Boolean(payload.revoked) };
}

export async function deleteSharedTrip(
  ownerToken: string,
  options: ApiOptions = {},
): Promise<{ tripId: string; deleted: boolean }> {
  const payload = await requestJson<{ tripId?: unknown; deleted?: unknown }>(
    '/shared',
    {
      method: 'DELETE',
      headers: bearerAuthHeader(ownerToken),
      signal: options.signal,
    },
    options,
  );

  if (typeof payload?.tripId !== 'string') {
    throw new AndiaApiError('Unable to stop sharing right now. Please try again.', 502);
  }

  return { tripId: payload.tripId, deleted: Boolean(payload.deleted) };
}

export async function uploadSharedMedia(
  token: string,
  input: {
    mediaId: string;
    variant: 'original' | 'thumb';
    bytes: Uint8Array;
    mime: string;
    placeId?: string;
  },
  options: ApiOptions = {},
): Promise<SharedMediaUploadResponse> {
  const safeMediaId = encodeURIComponent(sanitizeEntityId(input.mediaId, input.mediaId));
  const path =
    input.variant === 'thumb'
      ? `/shared/media/${safeMediaId}/thumb`
      : `/shared/media/${safeMediaId}`;

  const bodyBytes = new Uint8Array(input.bytes.byteLength);
  bodyBytes.set(input.bytes);

  const headers: Record<string, string> = {
    ...bearerAuthHeader(token),
    'Content-Type': input.mime,
    ...(input.placeId ? { 'X-Place-Id': sanitizeEntityId(input.placeId, input.placeId) } : {}),
    // Browsers manage Content-Length automatically and forbid setting it manually on fetch.
    ...(typeof window === 'undefined' ? { 'Content-Length': String(bodyBytes.byteLength) } : {}),
  };

  const payload = await requestJson<Partial<SharedMediaUploadResponse>>(
    path,
    {
      method: 'PUT',
      headers,
      body: bodyBytes,
      signal: options.signal,
    },
    options,
  );

  if (
    typeof payload?.mediaId !== 'string' ||
    typeof payload.bytes !== 'number' ||
    typeof payload.tripMediaBytes !== 'number'
  ) {
    throw new AndiaApiError('Shared media upload returned an incomplete response.', 502);
  }

  return {
    mediaId: payload.mediaId,
    variant: input.variant,
    bytes: payload.bytes,
    tripMediaBytes: payload.tripMediaBytes,
    tripMediaQuotaBytes:
      typeof payload.tripMediaQuotaBytes === 'number'
        ? payload.tripMediaQuotaBytes
        : 200 * 1024 * 1024,
  };
}

export async function deleteSharedMediaObject(
  token: string,
  mediaId: string,
  options: ApiOptions = {},
): Promise<{ mediaId: string; deleted: boolean; tripMediaBytes: number }> {
  const safeMediaId = encodeURIComponent(sanitizeEntityId(mediaId, mediaId));
  const payload = await requestJson<{
    mediaId?: unknown;
    deleted?: unknown;
    tripMediaBytes?: unknown;
  }>(
    `/shared/media/${safeMediaId}`,
    {
      method: 'DELETE',
      headers: bearerAuthHeader(token),
      signal: options.signal,
    },
    options,
  );

  return {
    mediaId: typeof payload?.mediaId === 'string' ? payload.mediaId : mediaId,
    deleted: Boolean(payload?.deleted),
    tripMediaBytes: typeof payload?.tripMediaBytes === 'number' ? payload.tripMediaBytes : 0,
  };
}

export async function fetchSharedMediaUrls(
  token: string,
  mediaIds: string[],
  options: ApiOptions = {},
): Promise<SharedMediaUrlsResponse> {
  const sanitized = [...new Set(mediaIds.map((id) => sanitizeEntityId(id, id)))].slice(0, 100);
  const payload = await requestJson<Partial<SharedMediaUrlsResponse>>(
    '/shared/media/urls',
    {
      method: 'POST',
      headers: {
        ...bearerAuthHeader(token),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ mediaIds: sanitized }),
      signal: options.signal,
    },
    options,
  );

  if (
    typeof payload?.expiresAt !== 'string' ||
    !payload.urls ||
    typeof payload.urls !== 'object' ||
    Array.isArray(payload.urls)
  ) {
    throw new AndiaApiError('Unable to fetch signed media URLs.', 502);
  }

  return {
    expiresAt: payload.expiresAt,
    urls: payload.urls as SharedMediaUrlsResponse['urls'],
  };
}
