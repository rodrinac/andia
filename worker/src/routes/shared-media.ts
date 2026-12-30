import {
  applyCorsHeaders,
  applySecurityHeaders,
  jsonResponse,
  logError,
  logInfo,
  readBoundedJsonBody,
} from '../http.ts';
import { checkRateLimit, UPLOAD_RATE_LIMIT_PERIOD_SECONDS } from '../rate-limit.ts';
import {
  authenticateSharedTrip,
  BUCKET_MEDIA_WARN_BYTES,
  countActiveMediaForPlace,
  isPlainObject,
  isValidEntityId,
  MAX_BUCKET_MEDIA_BYTES,
  MAX_MEDIA_PER_STOP,
  MAX_PHOTO_BYTES,
  MAX_THUMB_BYTES,
  MAX_TRIP_MEDIA_BYTES,
  requireEditorOrOwner,
  SIGNED_URL_TTL_SECONDS,
  signMediaPath,
  verifyMediaSignature,
} from '../shared-auth.ts';
import type { SharedMediaUrlsResponse, WorkerDeps, WorkerRuntimeEnv } from '../types.ts';

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/heic']);
const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1']);
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

function readAscii(bytes: Uint8Array, start: number, length: number): string {
  let out = '';
  for (let i = start; i < start + length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

/**
 * Verifies image file signatures (magic bytes) so uploads cannot spoof an
 * allowed image MIME type with arbitrary bytes.
 */
export function detectImageMime(bytes: Uint8Array): string | null {
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.byteLength >= PNG_SIGNATURE.length) {
    let matchesPng = true;
    for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
      if (bytes[i] !== PNG_SIGNATURE[i]) {
        matchesPng = false;
        break;
      }
    }
    if (matchesPng) return 'image/png';
  }
  if (
    bytes.byteLength >= 12 &&
    readAscii(bytes, 0, 4) === 'RIFF' &&
    readAscii(bytes, 8, 4) === 'WEBP'
  ) {
    return 'image/webp';
  }
  if (bytes.byteLength >= 12 && readAscii(bytes, 4, 4) === 'ftyp') {
    const majorBrand = readAscii(bytes, 8, 4).toLowerCase();
    if (HEIC_BRANDS.has(majorBrand)) {
      return 'image/heic';
    }
    const boxSize = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
    const scanEnd = Math.min(boxSize >= 16 ? boxSize : bytes.byteLength, bytes.byteLength, 64);
    for (let offset = 16; offset + 4 <= scanEnd; offset += 4) {
      if (HEIC_BRANDS.has(readAscii(bytes, offset, 4).toLowerCase())) {
        return 'image/heic';
      }
    }
  }
  return null;
}
const MAX_MEDIA_URLS_BODY_BYTES = 32 * 1024;
const MAX_MEDIA_IDS_PER_URLS_REQUEST = 100;
const MEDIA_KEY_PATTERN = /^trips\/[A-Za-z0-9_-]{1,80}\/[A-Za-z0-9_-]{1,80}(?:_thumb)?\.jpg$/;
const SIGNATURE_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

type MediaObjectRow = {
  trip_id: string;
  media_id: string;
  place_id: string | null;
  r2_key: string;
  thumb_key: string;
  original_bytes: number;
  thumb_bytes: number;
  bytes: number;
  mime: string;
  created_at: string;
};

function nowMs(deps?: WorkerDeps): number {
  return (deps?.now ?? Date.now)();
}

function parseBaseMime(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const base = headerValue.split(';')[0]?.trim().toLowerCase() ?? '';
  return base.length > 0 ? base : null;
}

async function readBoundedBinaryBody(
  request: Request,
  declaredLength: number,
  maxBytes: number,
): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; status: 400 | 413; error: string }> {
  if (!request.body) {
    return { ok: false, status: 400, error: 'Image request body is required.' };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        return { ok: false, status: 413, error: 'Image exceeds the maximum allowed size.' };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: 'Unable to read image request body.' };
  }

  if (totalBytes === 0) {
    return { ok: false, status: 400, error: 'Image request body is empty.' };
  }
  if (totalBytes !== declaredLength) {
    return { ok: false, status: 400, error: 'Content-Length does not match request body size.' };
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: merged };
}

function parsePlaceIdFromEntityJson(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (isPlainObject(parsed) && typeof parsed.placeId === 'string') {
      const trimmed = parsed.placeId.trim();
      return isValidEntityId(trimmed) ? trimmed : null;
    }
  } catch {
    return null;
  }
  return null;
}

export async function handleSharedMediaObject(
  request: Request,
  env: WorkerRuntimeEnv,
  corsOrigin: string | null,
  mediaId: string,
  variant: 'original' | 'thumb',
  deps?: WorkerDeps,
): Promise<Response> {
  if (!isValidEntityId(mediaId)) {
    return jsonResponse({ error: 'Invalid media ID.' }, { status: 400, corsOrigin });
  }

  if (request.method === 'PUT') {
    const authResult = await authenticateSharedTrip(request, env, corsOrigin);
    if (!authResult.ok) return authResult.response;
    const { auth } = authResult;
    const roleGuard = requireEditorOrOwner(auth, corsOrigin);
    if (roleGuard) return roleGuard;

    const limited = await checkRateLimit(request, env.UPLOAD_RATE_LIMITER, {
      periodSeconds: UPLOAD_RATE_LIMIT_PERIOD_SECONDS,
      failClosed: true,
      route: variant === 'thumb' ? '/api/shared/media/:id/thumb' : '/api/shared/media/:id',
      unavailableMessage: 'Media uploads are temporarily unavailable.',
      corsOrigin,
    });
    if (limited) return limited;

    if (!env.MEDIA_BUCKET) {
      return jsonResponse(
        { error: 'Shared media storage is unavailable.' },
        { status: 503, corsOrigin },
      );
    }

    const contentLengthHeader = request.headers.get('Content-Length');
    if (contentLengthHeader === null || contentLengthHeader.trim() === '') {
      return jsonResponse(
        { error: 'Content-Length header is required for media uploads.' },
        { status: 411, corsOrigin },
      );
    }
    if (!/^\d+$/.test(contentLengthHeader.trim())) {
      return jsonResponse(
        { error: 'Content-Length header must be a positive integer.' },
        { status: 400, corsOrigin },
      );
    }
    const declaredLength = Number(contentLengthHeader.trim());
    if (!Number.isSafeInteger(declaredLength) || declaredLength <= 0) {
      return jsonResponse(
        { error: 'Content-Length header must be a positive integer.' },
        { status: 400, corsOrigin },
      );
    }

    const mime = parseBaseMime(request.headers.get('Content-Type'));
    if (!mime || !ALLOWED_IMAGE_MIMES.has(mime)) {
      return jsonResponse(
        {
          error: 'Unsupported media type. Allowed: image/jpeg, image/png, image/webp, image/heic.',
        },
        { status: 415, corsOrigin },
      );
    }

    const maxBytes = variant === 'thumb' ? MAX_THUMB_BYTES : MAX_PHOTO_BYTES;
    if (declaredLength > maxBytes) {
      const limitLabel = variant === 'thumb' ? '512 KB' : '5 MB';
      return jsonResponse(
        {
          error:
            variant === 'thumb'
              ? `Thumbnail exceeds the ${limitLabel} limit.`
              : `Photo exceeds the ${limitLabel} limit.`,
        },
        { status: 413, corsOrigin },
      );
    }

    const placeHeader = request.headers.get('X-Place-Id')?.trim() ?? null;
    if (placeHeader !== null && placeHeader.length > 0 && !isValidEntityId(placeHeader)) {
      return jsonResponse({ error: 'Invalid X-Place-Id header.' }, { status: 400, corsOrigin });
    }

    const db = env.DB!;
    const existingObject = await db
      .prepare(
        `SELECT trip_id, media_id, place_id, r2_key, thumb_key, original_bytes, thumb_bytes, bytes, mime, created_at
         FROM media_objects
         WHERE trip_id = ? AND media_id = ?
         LIMIT 1`,
      )
      .bind(auth.tripId, mediaId)
      .first<MediaObjectRow>();

    const existingEntity = await db
      .prepare(
        "SELECT data, deleted FROM entities WHERE trip_id = ? AND kind = 'media' AND id = ? LIMIT 1",
      )
      .bind(auth.tripId, mediaId)
      .first<{ data: string | null; deleted: number }>();

    if (existingEntity && Number(existingEntity.deleted) === 1) {
      return jsonResponse(
        { error: 'Cannot upload media for a deleted item.' },
        { status: 409, corsOrigin },
      );
    }

    const placeId =
      parsePlaceIdFromEntityJson(existingEntity?.data ?? null) ??
      (placeHeader && placeHeader.length > 0 ? placeHeader : null) ??
      existingObject?.place_id ??
      null;

    if (placeId) {
      const activeCount = await countActiveMediaForPlace(
        db,
        auth.tripId,
        placeId,
        new Set([mediaId]),
      );
      if (activeCount >= MAX_MEDIA_PER_STOP) {
        return jsonResponse(
          { error: `Each stop can have at most ${MAX_MEDIA_PER_STOP} shared photos.` },
          { status: 409, corsOrigin },
        );
      }
    }

    const bodyResult = await readBoundedBinaryBody(request, declaredLength, maxBytes);
    if (!bodyResult.ok) {
      return jsonResponse({ error: bodyResult.error }, { status: bodyResult.status, corsOrigin });
    }
    const detectedMime = detectImageMime(bodyResult.bytes);
    if (!detectedMime || detectedMime !== mime) {
      return jsonResponse(
        { error: 'File contents do not match an allowed image format.' },
        { status: 415, corsOrigin },
      );
    }
    const actualBytes = bodyResult.bytes.byteLength;

    const prevVariantBytes = existingObject
      ? Number(variant === 'thumb' ? existingObject.thumb_bytes : existingObject.original_bytes)
      : 0;
    const deltaBytes = actualBytes - prevVariantBytes;

    if (auth.mediaBytes + deltaBytes > MAX_TRIP_MEDIA_BYTES) {
      return jsonResponse(
        { error: 'This shared trip has reached the 200 MB photo storage limit.' },
        { status: 413, corsOrigin },
      );
    }

    const globalRow = await db
      .prepare(
        'SELECT COALESCE(SUM(media_bytes), 0) AS total FROM shared_trips WHERE deleted_at IS NULL',
      )
      .first<{ total: number }>();
    const globalBytes = Number(globalRow?.total ?? 0);
    if (globalBytes + deltaBytes > MAX_BUCKET_MEDIA_BYTES) {
      logError({
        message: 'shared media bucket cap reached',
        event: 'media_storage_cap_reached',
        globalBytes,
        capBytes: MAX_BUCKET_MEDIA_BYTES,
      });
      return jsonResponse(
        { error: 'Storage full. Shared photo storage is temporarily at capacity.' },
        { status: 507, corsOrigin },
      );
    }

    const r2Key = existingObject?.r2_key ?? `trips/${auth.tripId}/${mediaId}.jpg`;
    const thumbKey = existingObject?.thumb_key ?? `trips/${auth.tripId}/${mediaId}_thumb.jpg`;
    const targetKey = variant === 'thumb' ? thumbKey : r2Key;

    await env.MEDIA_BUCKET.put(targetKey, bodyResult.bytes, {
      httpMetadata: { contentType: detectedMime },
    });

    const nextOriginalBytes =
      variant === 'original' ? actualBytes : Number(existingObject?.original_bytes ?? 0);
    const nextThumbBytes =
      variant === 'thumb' ? actualBytes : Number(existingObject?.thumb_bytes ?? 0);
    const nextTotalBytes = nextOriginalBytes + nextThumbBytes;
    const nextMime = variant === 'original' ? detectedMime : (existingObject?.mime ?? detectedMime);
    const timestamp = new Date(nowMs(deps)).toISOString();

    const batchResults = await db.batch([
      db
        .prepare(
          `INSERT INTO media_objects (
             trip_id, media_id, place_id, r2_key, thumb_key, original_bytes, thumb_bytes, bytes, mime, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (trip_id, media_id) DO UPDATE SET
             place_id = COALESCE(excluded.place_id, media_objects.place_id),
             original_bytes = excluded.original_bytes,
             thumb_bytes = excluded.thumb_bytes,
             bytes = excluded.bytes,
             mime = excluded.mime`,
        )
        .bind(
          auth.tripId,
          mediaId,
          placeId,
          r2Key,
          thumbKey,
          nextOriginalBytes,
          nextThumbBytes,
          nextTotalBytes,
          nextMime,
          existingObject?.created_at ?? timestamp,
        ),
      db
        .prepare('UPDATE shared_trips SET media_bytes = MAX(0, media_bytes + ?) WHERE id = ?')
        .bind(deltaBytes, auth.tripId),
      db.prepare('SELECT media_bytes FROM shared_trips WHERE id = ?').bind(auth.tripId),
    ]);

    const updatedTripRow = batchResults[2].results[0] as { media_bytes: number } | undefined;
    const tripMediaBytes = Number(
      updatedTripRow?.media_bytes ?? Math.max(0, auth.mediaBytes + deltaBytes),
    );

    const nextGlobalBytes = globalBytes + deltaBytes;
    if (nextGlobalBytes >= BUCKET_MEDIA_WARN_BYTES) {
      logInfo({
        message: 'shared media bucket usage above 80% threshold',
        event: 'media_storage_warn_threshold',
        globalBytes: nextGlobalBytes,
        warnBytes: BUCKET_MEDIA_WARN_BYTES,
        capBytes: MAX_BUCKET_MEDIA_BYTES,
      });
    }

    return jsonResponse(
      {
        mediaId,
        variant,
        bytes: actualBytes,
        tripMediaBytes,
        tripMediaQuotaBytes: MAX_TRIP_MEDIA_BYTES,
      },
      { status: 200, corsOrigin, cacheControl: 'no-store' },
    );
  }

  if (request.method === 'DELETE' && variant === 'original') {
    const authResult = await authenticateSharedTrip(request, env, corsOrigin);
    if (!authResult.ok) return authResult.response;
    const { auth } = authResult;
    const roleGuard = requireEditorOrOwner(auth, corsOrigin);
    if (roleGuard) return roleGuard;

    const db = env.DB!;
    const existingObject = await db
      .prepare(
        'SELECT r2_key, thumb_key, bytes FROM media_objects WHERE trip_id = ? AND media_id = ? LIMIT 1',
      )
      .bind(auth.tripId, mediaId)
      .first<{ r2_key: string; thumb_key: string; bytes: number }>();

    const existingEntity = await db
      .prepare(
        "SELECT deleted FROM entities WHERE trip_id = ? AND kind = 'media' AND id = ? LIMIT 1",
      )
      .bind(auth.tripId, mediaId)
      .first<{ deleted: number }>();

    if (existingObject && env.MEDIA_BUCKET) {
      await env.MEDIA_BUCKET.delete([existingObject.r2_key, existingObject.thumb_key]);
    }

    const bytesToFree = Number(existingObject?.bytes ?? 0);
    const timestamp = new Date(nowMs(deps)).toISOString();
    const statements: D1PreparedStatement[] = [];

    if (existingObject) {
      statements.push(
        db
          .prepare('DELETE FROM media_objects WHERE trip_id = ? AND media_id = ?')
          .bind(auth.tripId, mediaId),
        db
          .prepare('UPDATE shared_trips SET media_bytes = MAX(0, media_bytes - ?) WHERE id = ?')
          .bind(bytesToFree, auth.tripId),
      );
    }

    if (existingEntity && Number(existingEntity.deleted) === 0) {
      statements.push(
        db
          .prepare('UPDATE shared_trips SET rev = rev + 1 WHERE id = ? AND deleted_at IS NULL')
          .bind(auth.tripId),
        db
          .prepare(
            `UPDATE entities
             SET rev = (SELECT rev FROM shared_trips WHERE id = ?1),
                 data = NULL,
                 deleted = 1,
                 updated_by = NULL,
                 updated_at = ?2
             WHERE trip_id = ?1 AND kind = 'media' AND id = ?3`,
          )
          .bind(auth.tripId, timestamp, mediaId),
      );
    }

    statements.push(
      db.prepare('SELECT media_bytes FROM shared_trips WHERE id = ?').bind(auth.tripId),
    );

    const results = await db.batch(statements);
    const metaRow = results[results.length - 1].results[0] as { media_bytes: number } | undefined;

    return jsonResponse(
      {
        mediaId,
        deleted: true,
        tripMediaBytes: Number(metaRow?.media_bytes ?? Math.max(0, auth.mediaBytes - bytesToFree)),
      },
      { status: 200, corsOrigin, cacheControl: 'no-store' },
    );
  }

  return jsonResponse(
    { error: 'Method not allowed.' },
    {
      status: 405,
      corsOrigin,
      extraHeaders: { Allow: variant === 'thumb' ? 'PUT, OPTIONS' : 'PUT, DELETE, OPTIONS' },
    },
  );
}

export async function handleSharedMediaUrls(
  request: Request,
  url: URL,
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

  const secret = env.MEDIA_URL_SECRET?.trim();
  if (!secret) {
    return jsonResponse(
      { error: 'Signed media URLs are unavailable.' },
      { status: 503, corsOrigin },
    );
  }

  const bodyResult = await readBoundedJsonBody(request, MAX_MEDIA_URLS_BODY_BYTES);
  if (!bodyResult.ok) {
    return jsonResponse({ error: bodyResult.error }, { status: bodyResult.status, corsOrigin });
  }

  if (!isPlainObject(bodyResult.data) || !Array.isArray(bodyResult.data.mediaIds)) {
    return jsonResponse(
      { error: 'Field "mediaIds" must be an array of media IDs.' },
      { status: 400, corsOrigin },
    );
  }

  const rawIds = bodyResult.data.mediaIds;
  if (rawIds.length === 0 || rawIds.length > MAX_MEDIA_IDS_PER_URLS_REQUEST) {
    return jsonResponse(
      {
        error: `Field "mediaIds" must contain between 1 and ${MAX_MEDIA_IDS_PER_URLS_REQUEST} IDs.`,
      },
      { status: 400, corsOrigin },
    );
  }

  const uniqueIds = new Set<string>();
  for (const id of rawIds) {
    if (typeof id !== 'string' || !isValidEntityId(id)) {
      return jsonResponse(
        { error: 'All media IDs must be valid strings.' },
        { status: 400, corsOrigin },
      );
    }
    uniqueIds.add(id);
  }

  const idList = [...uniqueIds];
  const placeholders = idList.map(() => '?').join(', ');
  const rows = await env
    .DB!.prepare(
      `SELECT media_id, r2_key, thumb_key, original_bytes, thumb_bytes
     FROM media_objects
     WHERE trip_id = ? AND media_id IN (${placeholders})`,
    )
    .bind(auth.tripId, ...idList)
    .all<{
      media_id: string;
      r2_key: string;
      thumb_key: string;
      original_bytes: number;
      thumb_bytes: number;
    }>();

  const exp = Math.floor(nowMs(deps) / 1000) + SIGNED_URL_TTL_SECONDS;
  const urls: SharedMediaUrlsResponse['urls'] = {};

  for (const row of rows.results) {
    let originalUrl: string | null = null;
    let thumbUrl: string | null = null;

    if (Number(row.original_bytes) > 0) {
      const sig = await signMediaPath(row.r2_key, exp, secret);
      originalUrl = `${url.origin}/m/${row.r2_key}?exp=${exp}&sig=${sig}`;
    }
    if (Number(row.thumb_bytes) > 0) {
      const sig = await signMediaPath(row.thumb_key, exp, secret);
      thumbUrl = `${url.origin}/m/${row.thumb_key}?exp=${exp}&sig=${sig}`;
    }

    urls[row.media_id] = { originalUrl, thumbUrl };
  }

  const response: SharedMediaUrlsResponse = {
    expiresAt: new Date(exp * 1000).toISOString(),
    urls,
  };
  return jsonResponse(response, { status: 200, corsOrigin, cacheControl: 'no-store' });
}

export async function handleSignedMediaDownload(
  request: Request,
  url: URL,
  env: WorkerRuntimeEnv,
  corsOrigin: string | null,
  deps?: WorkerDeps,
): Promise<Response> {
  if (request.method !== 'GET') {
    return jsonResponse(
      { error: 'Method not allowed.' },
      { status: 405, corsOrigin, extraHeaders: { Allow: 'GET, OPTIONS' } },
    );
  }

  const secret = env.MEDIA_URL_SECRET?.trim();
  if (!secret || !env.MEDIA_BUCKET) {
    return jsonResponse(
      { error: 'Shared media storage is unavailable.' },
      { status: 503, corsOrigin },
    );
  }

  const key = url.pathname.slice('/m/'.length);
  if (!MEDIA_KEY_PATTERN.test(key)) {
    return jsonResponse({ error: 'Invalid media key.' }, { status: 400, corsOrigin });
  }

  for (const paramKey of url.searchParams.keys()) {
    if (paramKey !== 'exp' && paramKey !== 'sig') {
      return jsonResponse({ error: 'Invalid media signature.' }, { status: 403, corsOrigin });
    }
  }

  const expRaw = url.searchParams.get('exp');
  const sig = url.searchParams.get('sig');
  if (!expRaw || !/^\d+$/.test(expRaw) || !sig || !SIGNATURE_PATTERN.test(sig)) {
    return jsonResponse({ error: 'Invalid media signature.' }, { status: 403, corsOrigin });
  }

  const exp = Number(expRaw);
  if (!Number.isSafeInteger(exp) || exp <= 0) {
    return jsonResponse({ error: 'Invalid media signature.' }, { status: 403, corsOrigin });
  }

  const nowSeconds = Math.floor(nowMs(deps) / 1000);
  if (exp < nowSeconds) {
    return jsonResponse({ error: 'Signed media URL has expired.' }, { status: 403, corsOrigin });
  }

  const valid = await verifyMediaSignature(key, exp, sig, secret);
  if (!valid) {
    return jsonResponse({ error: 'Invalid media signature.' }, { status: 403, corsOrigin });
  }

  const object = await env.MEDIA_BUCKET.get(key);
  if (!object) {
    return jsonResponse({ error: 'Media not found.' }, { status: 404, corsOrigin });
  }

  const headers = new Headers({
    'Content-Type': object.httpMetadata?.contentType ?? 'image/jpeg',
    'Cache-Control': 'private, max-age=600',
    'Cross-Origin-Resource-Policy': 'cross-origin',
  });
  applySecurityHeaders(headers);
  applyCorsHeaders(headers, corsOrigin);

  return new Response(object.body, { status: 200, headers });
}
