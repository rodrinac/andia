import { jsonResponse, readBoundedJsonBody } from '../http.ts';
import { checkRateLimit, GENERAL_RATE_LIMIT_PERIOD_SECONDS } from '../rate-limit.ts';
import {
  authenticateSharedTrip,
  deleteR2Prefix,
  generateId,
  generateOpaqueToken,
  isPlainObject,
  isValidEntityId,
  MAX_CHANGES_BODY_BYTES,
  MAX_CHANGES_PER_REQUEST,
  MAX_ENTITY_BYTES,
  MAX_MEDIA_PER_STOP,
  MAX_SNAPSHOT_BODY_BYTES,
  MAX_SNAPSHOT_ENTITIES,
  MAX_TRIP_MEDIA_BYTES,
  normalizeAuthor,
  requireEditorOrOwner,
  requireOwner,
  sha256Hex,
  utf8ByteLength,
} from '../shared-auth.ts';
import type {
  SharedChangesResponse,
  SharedEntity,
  SharedEntityKind,
  SharedTripCreateResponse,
  SharedTripSnapshotResponse,
  WorkerDeps,
  WorkerRuntimeEnv,
} from '../types.ts';

const VALID_KINDS = new Set<SharedEntityKind>(['trip', 'place', 'media']);
const DEFAULT_CHANGES_LIMIT = 100;
const MAX_CHANGES_LIMIT = 200;

type EntityRow = {
  kind: SharedEntityKind;
  id: string;
  rev: number;
  data: string | null;
  deleted: number;
  updated_by: string | null;
  updated_at: string;
};

type ValidatedChange = {
  kind: SharedEntityKind;
  id: string;
  deleted: boolean;
  dataJson: string | null;
  dataObj: Record<string, unknown> | null;
};

function parseEntityRow(row: EntityRow): SharedEntity {
  let parsedData: Record<string, unknown> | null = null;
  if (row.deleted === 0 && typeof row.data === 'string') {
    try {
      const candidate: unknown = JSON.parse(row.data);
      if (isPlainObject(candidate)) {
        parsedData = candidate;
      }
    } catch {
      parsedData = null;
    }
  }
  return {
    kind: row.kind,
    id: row.id,
    rev: Number(row.rev),
    data: row.deleted === 1 ? null : parsedData,
    deleted: row.deleted === 1,
    updatedBy: row.updated_by ?? null,
    updatedAt: row.updated_at,
  };
}

function nowIso(deps?: WorkerDeps): string {
  return new Date((deps?.now ?? Date.now)()).toISOString();
}

function parseEntityKey(kind: SharedEntityKind, id: string): string {
  return `${kind}:${id}`;
}

function validatePositiveNonNegativeInt(raw: string | null, fallback: number): number | null {
  if (raw === null) return fallback;
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed < 0) return null;
  return parsed;
}

function validateSnapshotEntities(rawBody: unknown):
  | {
      ok: true;
      author: string | null;
      entities: Array<{
        kind: SharedEntityKind;
        id: string;
        dataJson: string;
        dataObj: Record<string, unknown>;
      }>;
    }
  | { ok: false; status: 400 | 413; error: string } {
  if (!isPlainObject(rawBody)) {
    return { ok: false, status: 400, error: 'Request body must be a JSON object.' };
  }

  const authorResult = normalizeAuthor(rawBody.author);
  if (!authorResult.ok) {
    return { ok: false, status: 400, error: authorResult.error };
  }

  if (!Array.isArray(rawBody.entities) || rawBody.entities.length === 0) {
    return { ok: false, status: 400, error: 'Field "entities" must be a non-empty array.' };
  }
  if (rawBody.entities.length > MAX_SNAPSHOT_ENTITIES) {
    return {
      ok: false,
      status: 413,
      error: `Snapshot must contain ${MAX_SNAPSHOT_ENTITIES} entities or fewer.`,
    };
  }

  const seenKeys = new Set<string>();
  const mediaCountByPlace = new Map<string, number>();
  let tripCount = 0;
  const entities: Array<{
    kind: SharedEntityKind;
    id: string;
    dataJson: string;
    dataObj: Record<string, unknown>;
  }> = [];

  for (const item of rawBody.entities) {
    if (!isPlainObject(item)) {
      return { ok: false, status: 400, error: 'Each entity must be a JSON object.' };
    }
    const kind = item.kind;
    const id = item.id;
    if (typeof kind !== 'string' || !VALID_KINDS.has(kind as SharedEntityKind)) {
      return { ok: false, status: 400, error: 'Entity "kind" must be trip, place, or media.' };
    }
    if (typeof id !== 'string' || !isValidEntityId(id)) {
      return { ok: false, status: 400, error: 'Entity "id" is invalid.' };
    }
    const typedKind = kind as SharedEntityKind;
    const key = parseEntityKey(typedKind, id);
    if (seenKeys.has(key)) {
      return { ok: false, status: 400, error: `Duplicate entity "${key}" in snapshot.` };
    }
    seenKeys.add(key);

    if (!isPlainObject(item.data)) {
      return { ok: false, status: 400, error: 'Each entity requires an object "data" field.' };
    }
    const dataJson = JSON.stringify(item.data);
    if (utf8ByteLength(dataJson) > MAX_ENTITY_BYTES) {
      return {
        ok: false,
        status: 413,
        error: `Entity "${key}" exceeds the 16 KB limit.`,
      };
    }

    if (typedKind === 'trip') {
      tripCount += 1;
    } else if (typedKind === 'media' && typeof item.data.placeId === 'string') {
      const count = (mediaCountByPlace.get(item.data.placeId) ?? 0) + 1;
      if (count > MAX_MEDIA_PER_STOP) {
        return {
          ok: false,
          status: 400,
          error: `Each stop can have at most ${MAX_MEDIA_PER_STOP} shared photos.`,
        };
      }
      mediaCountByPlace.set(item.data.placeId, count);
    }

    entities.push({ kind: typedKind, id, dataJson, dataObj: item.data });
  }

  if (tripCount !== 1) {
    return { ok: false, status: 400, error: 'Snapshot must contain exactly one trip entity.' };
  }

  return { ok: true, author: authorResult.author, entities };
}

function validateChangesBody(
  rawBody: unknown,
):
  | { ok: true; author: string | null; changes: ValidatedChange[] }
  | { ok: false; status: 400 | 413; error: string } {
  if (!isPlainObject(rawBody)) {
    return { ok: false, status: 400, error: 'Request body must be a JSON object.' };
  }

  const authorResult = normalizeAuthor(rawBody.author);
  if (!authorResult.ok) {
    return { ok: false, status: 400, error: authorResult.error };
  }

  if (!Array.isArray(rawBody.changes) || rawBody.changes.length === 0) {
    return { ok: false, status: 400, error: 'Field "changes" must be a non-empty array.' };
  }
  if (rawBody.changes.length > MAX_CHANGES_PER_REQUEST) {
    return {
      ok: false,
      status: 413,
      error: `Each batch must contain ${MAX_CHANGES_PER_REQUEST} changes or fewer.`,
    };
  }

  // Last-write-wins in arrival order within the same batch.
  const deduped = new Map<string, ValidatedChange>();

  for (const item of rawBody.changes) {
    if (!isPlainObject(item)) {
      return { ok: false, status: 400, error: 'Each change must be a JSON object.' };
    }
    const kind = item.kind;
    const id = item.id;
    if (typeof kind !== 'string' || !VALID_KINDS.has(kind as SharedEntityKind)) {
      return { ok: false, status: 400, error: 'Change "kind" must be trip, place, or media.' };
    }
    if (typeof id !== 'string' || !isValidEntityId(id)) {
      return { ok: false, status: 400, error: 'Change "id" is invalid.' };
    }
    if (item.deleted !== undefined && typeof item.deleted !== 'boolean') {
      return { ok: false, status: 400, error: 'Change "deleted" must be a boolean.' };
    }

    const typedKind = kind as SharedEntityKind;
    const deleted = item.deleted === true;
    if (deleted) {
      deduped.set(parseEntityKey(typedKind, id), {
        kind: typedKind,
        id,
        deleted: true,
        dataJson: null,
        dataObj: null,
      });
      continue;
    }

    if (!isPlainObject(item.data)) {
      return {
        ok: false,
        status: 400,
        error: 'Non-deleted changes require an object "data" field.',
      };
    }
    const dataJson = JSON.stringify(item.data);
    if (utf8ByteLength(dataJson) > MAX_ENTITY_BYTES) {
      return {
        ok: false,
        status: 413,
        error: `Change "${typedKind}:${id}" exceeds the 16 KB limit.`,
      };
    }

    deduped.set(parseEntityKey(typedKind, id), {
      kind: typedKind,
      id,
      deleted: false,
      dataJson,
      dataObj: item.data,
    });
  }

  return { ok: true, author: authorResult.author, changes: [...deduped.values()] };
}

async function checkMediaCapForChanges(
  db: D1Database,
  tripId: string,
  changes: ValidatedChange[],
): Promise<boolean> {
  const mediaChanges = changes.filter((change) => change.kind === 'media');
  if (mediaChanges.length === 0) return true;

  const affectedPlaces = new Set<string>();
  for (const change of mediaChanges) {
    if (!change.deleted && typeof change.dataObj?.placeId === 'string') {
      affectedPlaces.add(change.dataObj.placeId);
    }
  }
  if (affectedPlaces.size === 0) return true;

  const existingEntities = await db
    .prepare(
      `SELECT id, json_extract(data, '$.placeId') AS place_id
       FROM entities
       WHERE trip_id = ? AND kind = 'media' AND deleted = 0`,
    )
    .bind(tripId)
    .all<{ id: string; place_id: string | null }>();

  const existingObjects = await db
    .prepare(
      'SELECT media_id, place_id FROM media_objects WHERE trip_id = ? AND place_id IS NOT NULL',
    )
    .bind(tripId)
    .all<{ media_id: string; place_id: string }>();

  const mediaPlaceMap = new Map<string, string>();
  for (const row of existingObjects.results) {
    mediaPlaceMap.set(row.media_id, row.place_id);
  }
  for (const row of existingEntities.results) {
    if (row.place_id) {
      mediaPlaceMap.set(row.id, row.place_id);
    }
  }

  for (const change of mediaChanges) {
    if (change.deleted) {
      mediaPlaceMap.delete(change.id);
    } else if (typeof change.dataObj?.placeId === 'string') {
      mediaPlaceMap.set(change.id, change.dataObj.placeId);
    }
  }

  const counts = new Map<string, number>();
  for (const placeId of mediaPlaceMap.values()) {
    counts.set(placeId, (counts.get(placeId) ?? 0) + 1);
  }

  for (const placeId of affectedPlaces) {
    if ((counts.get(placeId) ?? 0) > MAX_MEDIA_PER_STOP) {
      return false;
    }
  }
  return true;
}

export async function handleSharedRoot(
  request: Request,
  url: URL,
  env: WorkerRuntimeEnv,
  corsOrigin: string | null,
  deps?: WorkerDeps,
): Promise<Response> {
  if (request.method === 'POST') {
    if ([...url.searchParams.keys()].length > 0) {
      return jsonResponse(
        { error: 'Query parameters are not allowed on this route.' },
        { status: 400, corsOrigin },
      );
    }

    const limited = await checkRateLimit(request, env.RATE_LIMITER, {
      periodSeconds: GENERAL_RATE_LIMIT_PERIOD_SECONDS,
      failClosed: true,
      route: '/api/shared',
      unavailableMessage: 'Shared trips are temporarily unavailable.',
      corsOrigin,
    });
    if (limited) return limited;

    if (!env.DB) {
      return jsonResponse(
        { error: 'Shared trips storage is unavailable.' },
        { status: 503, corsOrigin },
      );
    }

    const bodyResult = await readBoundedJsonBody(request, MAX_SNAPSHOT_BODY_BYTES);
    if (!bodyResult.ok) {
      return jsonResponse({ error: bodyResult.error }, { status: bodyResult.status, corsOrigin });
    }

    const validated = validateSnapshotEntities(bodyResult.data);
    if (!validated.ok) {
      return jsonResponse({ error: validated.error }, { status: validated.status, corsOrigin });
    }

    const tripId = generateId('trp');
    const linkId = generateId('lnk');
    const shareToken = generateOpaqueToken();
    const ownerToken = generateOpaqueToken();
    const [shareTokenHash, ownerTokenHash] = await Promise.all([
      sha256Hex(shareToken),
      sha256Hex(ownerToken),
    ]);
    const timestamp = nowIso(deps);

    const statements: D1PreparedStatement[] = [
      env.DB.prepare(
        'INSERT INTO shared_trips (id, owner_token_hash, rev, media_bytes, created_at, deleted_at) VALUES (?, ?, 1, 0, ?, NULL)',
      ).bind(tripId, ownerTokenHash, timestamp),
      env.DB.prepare(
        "INSERT INTO share_links (id, trip_id, token_hash, role, created_at, revoked_at) VALUES (?, ?, ?, 'editor', ?, NULL)",
      ).bind(linkId, tripId, shareTokenHash, timestamp),
    ];

    for (const entity of validated.entities) {
      statements.push(
        env.DB.prepare(
          'INSERT INTO entities (trip_id, kind, id, rev, data, deleted, updated_by, updated_at) VALUES (?, ?, ?, 1, ?, 0, ?, ?)',
        ).bind(tripId, entity.kind, entity.id, entity.dataJson, validated.author, timestamp),
      );
    }

    await env.DB.batch(statements);

    const response: SharedTripCreateResponse = {
      tripId,
      shareToken,
      ownerToken,
      rev: 1,
    };
    return jsonResponse(response, { status: 201, corsOrigin, cacheControl: 'no-store' });
  }

  if (request.method === 'GET') {
    if (url.searchParams.has('token')) {
      return jsonResponse(
        { error: 'Tokens must be sent in the Authorization header, never in the URL.' },
        { status: 400, corsOrigin },
      );
    }
    if ([...url.searchParams.keys()].length > 0) {
      return jsonResponse(
        { error: 'Query parameters are not allowed on this route.' },
        { status: 400, corsOrigin },
      );
    }

    const authResult = await authenticateSharedTrip(request, env, corsOrigin);
    if (!authResult.ok) return authResult.response;
    const { auth } = authResult;
    const db = env.DB!;

    const [entityResult, linkResult] = await db.batch([
      db
        .prepare(
          'SELECT kind, id, rev, data, deleted, updated_by, updated_at FROM entities WHERE trip_id = ? AND deleted = 0 ORDER BY kind ASC, id ASC',
        )
        .bind(auth.tripId),
      db
        .prepare('SELECT id FROM share_links WHERE trip_id = ? AND revoked_at IS NULL LIMIT 1')
        .bind(auth.tripId),
    ]);

    const entities = (entityResult.results as EntityRow[]).map(parseEntityRow);
    const hasActiveShareLink = linkResult.results.length > 0;

    const response: SharedTripSnapshotResponse = {
      tripId: auth.tripId,
      role: auth.role,
      rev: auth.rev,
      mediaBytes: auth.mediaBytes,
      mediaQuotaBytes: MAX_TRIP_MEDIA_BYTES,
      hasActiveShareLink,
      entities,
    };
    return jsonResponse(response, { status: 200, corsOrigin, cacheControl: 'no-store' });
  }

  if (request.method === 'DELETE') {
    const authResult = await authenticateSharedTrip(request, env, corsOrigin);
    if (!authResult.ok) return authResult.response;
    const { auth } = authResult;
    const ownerGuard = requireOwner(auth, corsOrigin);
    if (ownerGuard) return ownerGuard;

    const timestamp = nowIso(deps);
    if (env.MEDIA_BUCKET) {
      await deleteR2Prefix(env.MEDIA_BUCKET, `trips/${auth.tripId}/`);
    }

    const db = env.DB!;
    await db.batch([
      db
        .prepare('UPDATE share_links SET revoked_at = ? WHERE trip_id = ? AND revoked_at IS NULL')
        .bind(timestamp, auth.tripId),
      db.prepare('DELETE FROM media_objects WHERE trip_id = ?').bind(auth.tripId),
      db.prepare('DELETE FROM entities WHERE trip_id = ?').bind(auth.tripId),
      db
        .prepare('UPDATE shared_trips SET deleted_at = ?, media_bytes = 0 WHERE id = ?')
        .bind(timestamp, auth.tripId),
    ]);

    return jsonResponse(
      { tripId: auth.tripId, deleted: true },
      { status: 200, corsOrigin, cacheControl: 'no-store' },
    );
  }

  return jsonResponse(
    { error: 'Method not allowed.' },
    { status: 405, corsOrigin, extraHeaders: { Allow: 'GET, POST, DELETE, OPTIONS' } },
  );
}

export async function handleSharedChanges(
  request: Request,
  url: URL,
  env: WorkerRuntimeEnv,
  corsOrigin: string | null,
  deps?: WorkerDeps,
): Promise<Response> {
  if (request.method === 'GET') {
    for (const key of url.searchParams.keys()) {
      if (key === 'token') {
        return jsonResponse(
          { error: 'Tokens must be sent in the Authorization header, never in the URL.' },
          { status: 400, corsOrigin },
        );
      }
      if (key !== 'since' && key !== 'limit') {
        return jsonResponse(
          { error: `Unknown query parameter "${key}".` },
          { status: 400, corsOrigin },
        );
      }
    }

    const since = validatePositiveNonNegativeInt(url.searchParams.get('since'), 0);
    if (since === null) {
      return jsonResponse(
        { error: 'Query parameter "since" must be a non-negative integer.' },
        { status: 400, corsOrigin },
      );
    }

    const limit = validatePositiveNonNegativeInt(
      url.searchParams.get('limit'),
      DEFAULT_CHANGES_LIMIT,
    );
    if (limit === null || limit < 1 || limit > MAX_CHANGES_LIMIT) {
      return jsonResponse(
        { error: `Query parameter "limit" must be an integer between 1 and ${MAX_CHANGES_LIMIT}.` },
        { status: 400, corsOrigin },
      );
    }

    const authResult = await authenticateSharedTrip(request, env, corsOrigin);
    if (!authResult.ok) return authResult.response;
    const { auth } = authResult;
    const db = env.DB!;

    const fetched = await db
      .prepare(
        `SELECT kind, id, rev, data, deleted, updated_by, updated_at
         FROM entities
         WHERE trip_id = ? AND rev > ?
         ORDER BY rev ASC, kind ASC, id ASC
         LIMIT ?`,
      )
      .bind(auth.tripId, since, limit + 1)
      .all<EntityRow>();

    let pageRows = fetched.results;
    let hasMore = false;

    if (pageRows.length > limit) {
      const overflowRev = Number(pageRows[limit].rev);
      const lastInWindowRev = Number(pageRows[limit - 1].rev);
      if (lastInWindowRev === overflowRev) {
        const trimmed = pageRows.slice(0, limit).filter((row) => Number(row.rev) < overflowRev);
        if (trimmed.length > 0) {
          pageRows = trimmed;
          hasMore = true;
        } else {
          // Every row in the window belongs to the same revision; return the full revision atomically.
          const fullRev = await db
            .prepare(
              `SELECT kind, id, rev, data, deleted, updated_by, updated_at
               FROM entities
               WHERE trip_id = ? AND rev = ?
               ORDER BY kind ASC, id ASC`,
            )
            .bind(auth.tripId, overflowRev)
            .all<EntityRow>();
          pageRows = fullRev.results;
          const nextRow = await db
            .prepare('SELECT 1 AS exists_flag FROM entities WHERE trip_id = ? AND rev > ? LIMIT 1')
            .bind(auth.tripId, overflowRev)
            .first<{ exists_flag: number }>();
          hasMore = nextRow !== null;
        }
      } else {
        pageRows = pageRows.slice(0, limit);
        hasMore = true;
      }
    }

    const changes = pageRows.map(parseEntityRow);
    const nextSince =
      changes.length > 0
        ? Math.max(since, ...changes.map((entry) => entry.rev))
        : Math.max(since, auth.rev);

    const response: SharedChangesResponse = {
      tripId: auth.tripId,
      rev: auth.rev,
      since,
      nextSince,
      hasMore,
      mediaBytes: auth.mediaBytes,
      changes,
    };
    return jsonResponse(response, { status: 200, corsOrigin, cacheControl: 'no-store' });
  }

  if (request.method === 'POST') {
    const authResult = await authenticateSharedTrip(request, env, corsOrigin);
    if (!authResult.ok) return authResult.response;
    const { auth } = authResult;
    const roleGuard = requireEditorOrOwner(auth, corsOrigin);
    if (roleGuard) return roleGuard;

    const limited = await checkRateLimit(request, env.RATE_LIMITER, {
      periodSeconds: GENERAL_RATE_LIMIT_PERIOD_SECONDS,
      failClosed: true,
      route: '/api/shared/changes',
      unavailableMessage: 'Shared trips are temporarily unavailable.',
      corsOrigin,
    });
    if (limited) return limited;

    const bodyResult = await readBoundedJsonBody(request, MAX_CHANGES_BODY_BYTES);
    if (!bodyResult.ok) {
      return jsonResponse({ error: bodyResult.error }, { status: bodyResult.status, corsOrigin });
    }

    const validated = validateChangesBody(bodyResult.data);
    if (!validated.ok) {
      return jsonResponse({ error: validated.error }, { status: validated.status, corsOrigin });
    }

    const db = env.DB!;
    const withinCap = await checkMediaCapForChanges(db, auth.tripId, validated.changes);
    if (!withinCap) {
      return jsonResponse(
        { error: `Each stop can have at most ${MAX_MEDIA_PER_STOP} shared photos.` },
        { status: 409, corsOrigin },
      );
    }

    const deletedMediaIds = validated.changes
      .filter((change) => change.kind === 'media' && change.deleted)
      .map((change) => change.id);

    const mediaToDelete: Array<{
      media_id: string;
      r2_key: string;
      thumb_key: string;
      bytes: number;
    }> = [];
    if (deletedMediaIds.length > 0) {
      const placeholders = deletedMediaIds.map(() => '?').join(', ');
      const found = await db
        .prepare(
          `SELECT media_id, r2_key, thumb_key, bytes FROM media_objects WHERE trip_id = ? AND media_id IN (${placeholders})`,
        )
        .bind(auth.tripId, ...deletedMediaIds)
        .all<{ media_id: string; r2_key: string; thumb_key: string; bytes: number }>();
      mediaToDelete.push(...found.results);
    }

    const timestamp = nowIso(deps);
    const statements: D1PreparedStatement[] = [
      db
        .prepare('UPDATE shared_trips SET rev = rev + 1 WHERE id = ? AND deleted_at IS NULL')
        .bind(auth.tripId),
    ];

    for (const change of validated.changes) {
      statements.push(
        db
          .prepare(
            `INSERT INTO entities (trip_id, kind, id, rev, data, deleted, updated_by, updated_at)
             VALUES (?1, ?2, ?3, (SELECT rev FROM shared_trips WHERE id = ?1), ?4, ?5, ?6, ?7)
             ON CONFLICT (trip_id, kind, id) DO UPDATE SET
               rev = excluded.rev,
               data = excluded.data,
               deleted = excluded.deleted,
               updated_by = excluded.updated_by,
               updated_at = excluded.updated_at`,
          )
          .bind(
            auth.tripId,
            change.kind,
            change.id,
            change.deleted ? null : change.dataJson,
            change.deleted ? 1 : 0,
            validated.author,
            timestamp,
          ),
      );
    }

    let bytesToFree = 0;
    const keysToDelete: string[] = [];
    for (const row of mediaToDelete) {
      bytesToFree += Number(row.bytes);
      keysToDelete.push(row.r2_key, row.thumb_key);
      statements.push(
        db
          .prepare('DELETE FROM media_objects WHERE trip_id = ? AND media_id = ?')
          .bind(auth.tripId, row.media_id),
      );
    }
    if (bytesToFree > 0) {
      statements.push(
        db
          .prepare('UPDATE shared_trips SET media_bytes = MAX(0, media_bytes - ?) WHERE id = ?')
          .bind(bytesToFree, auth.tripId),
      );
    }

    statements.push(
      db.prepare('SELECT rev, media_bytes FROM shared_trips WHERE id = ?').bind(auth.tripId),
    );

    const results = await db.batch(statements);
    const metaRow = (results[results.length - 1].results[0] ?? {
      rev: auth.rev + 1,
      media_bytes: Math.max(0, auth.mediaBytes - bytesToFree),
    }) as { rev: number; media_bytes: number };

    if (keysToDelete.length > 0 && env.MEDIA_BUCKET) {
      await env.MEDIA_BUCKET.delete(keysToDelete);
    }

    const updatedRev = Number(metaRow.rev);
    const entities: SharedEntity[] = validated.changes.map((change) => ({
      kind: change.kind,
      id: change.id,
      rev: updatedRev,
      data: change.deleted ? null : change.dataObj,
      deleted: change.deleted,
      updatedBy: validated.author,
      updatedAt: timestamp,
    }));

    return jsonResponse(
      {
        tripId: auth.tripId,
        rev: updatedRev,
        mediaBytes: Number(metaRow.media_bytes),
        entities,
      },
      { status: 200, corsOrigin, cacheControl: 'no-store' },
    );
  }

  return jsonResponse(
    { error: 'Method not allowed.' },
    { status: 405, corsOrigin, extraHeaders: { Allow: 'GET, POST, OPTIONS' } },
  );
}

export async function handleSharedLinksRotate(
  request: Request,
  env: WorkerRuntimeEnv,
  corsOrigin: string | null,
  deps?: WorkerDeps,
): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonResponse(
      { error: 'Method not allowed.' },
      { status: 405, corsOrigin, extraHeaders: { Allow: 'POST, OPTIONS' } },
    );
  }

  const authResult = await authenticateSharedTrip(request, env, corsOrigin);
  if (!authResult.ok) return authResult.response;
  const { auth } = authResult;
  const ownerGuard = requireOwner(auth, corsOrigin);
  if (ownerGuard) return ownerGuard;

  const newLinkId = generateId('lnk');
  const newShareToken = generateOpaqueToken();
  const newTokenHash = await sha256Hex(newShareToken);
  const timestamp = nowIso(deps);
  const db = env.DB!;

  await db.batch([
    db
      .prepare('UPDATE share_links SET revoked_at = ? WHERE trip_id = ? AND revoked_at IS NULL')
      .bind(timestamp, auth.tripId),
    db
      .prepare(
        "INSERT INTO share_links (id, trip_id, token_hash, role, created_at, revoked_at) VALUES (?, ?, ?, 'editor', ?, NULL)",
      )
      .bind(newLinkId, auth.tripId, newTokenHash, timestamp),
  ]);

  return jsonResponse(
    { tripId: auth.tripId, shareToken: newShareToken },
    { status: 200, corsOrigin, cacheControl: 'no-store' },
  );
}

export async function handleSharedLinksRevoke(
  request: Request,
  env: WorkerRuntimeEnv,
  corsOrigin: string | null,
  deps?: WorkerDeps,
): Promise<Response> {
  if (request.method !== 'DELETE') {
    return jsonResponse(
      { error: 'Method not allowed.' },
      { status: 405, corsOrigin, extraHeaders: { Allow: 'DELETE, OPTIONS' } },
    );
  }

  const authResult = await authenticateSharedTrip(request, env, corsOrigin);
  if (!authResult.ok) return authResult.response;
  const { auth } = authResult;
  const ownerGuard = requireOwner(auth, corsOrigin);
  if (ownerGuard) return ownerGuard;

  const timestamp = nowIso(deps);
  await env
    .DB!.prepare('UPDATE share_links SET revoked_at = ? WHERE trip_id = ? AND revoked_at IS NULL')
    .bind(timestamp, auth.tripId)
    .run();

  return jsonResponse(
    { tripId: auth.tripId, revoked: true },
    { status: 200, corsOrigin, cacheControl: 'no-store' },
  );
}
