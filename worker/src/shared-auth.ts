import { jsonResponse } from './http.ts';
import type { SharedRole, WorkerRuntimeEnv } from './types.ts';

export const MAX_ENTITY_BYTES = 16 * 1024;
export const MAX_SNAPSHOT_BODY_BYTES = 512 * 1024;
export const MAX_SNAPSHOT_ENTITIES = 250;
export const MAX_CHANGES_BODY_BYTES = 256 * 1024;
export const MAX_CHANGES_PER_REQUEST = 100;
export const MAX_MEDIA_PER_STOP = 4;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_THUMB_BYTES = 512 * 1024;
export const MAX_TRIP_MEDIA_BYTES = 200 * 1024 * 1024;
export const MAX_BUCKET_MEDIA_BYTES = 9_000_000_000;
export const BUCKET_MEDIA_WARN_BYTES = 7_200_000_000;
export const SIGNED_URL_TTL_SECONDS = 600;
export const MAX_AUTHOR_LENGTH = 80;

const ENTITY_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const BEARER_PATTERN = /^Bearer\s+([A-Za-z0-9_-]{16,128})$/i;
const textEncoder = new TextEncoder();

export type SharedAuthContext = {
  tripId: string;
  role: SharedRole;
  rev: number;
  mediaBytes: number;
};

export type AuthResult = { ok: true; auth: SharedAuthContext } | { ok: false; response: Response };

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function utf8ByteLength(text: string): number {
  return textEncoder.encode(text).byteLength;
}

export function generateOpaqueToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export function generateId(prefix: string): string {
  return `${prefix}_${generateOpaqueToken()}`;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

export function isValidEntityId(id: string): boolean {
  return ENTITY_ID_PATTERN.test(id);
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

export function normalizeAuthor(
  value: unknown,
): { ok: true; author: string | null } | { ok: false; error: string } {
  if (value === undefined || value === null) {
    return { ok: true, author: null };
  }
  if (typeof value !== 'string') {
    return { ok: false, error: 'Field "author" must be a string.' };
  }
  const trimmed = value.trim();
  if (trimmed.length > MAX_AUTHOR_LENGTH) {
    return { ok: false, error: `Field "author" must be ${MAX_AUTHOR_LENGTH} characters or fewer.` };
  }
  return { ok: true, author: trimmed.length > 0 ? trimmed : null };
}

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('Authorization');
  if (!header) return null;
  const match = header.trim().match(BEARER_PATTERN);
  return match ? match[1] : null;
}

export async function authenticateSharedTrip(
  request: Request,
  env: WorkerRuntimeEnv,
  corsOrigin: string | null,
): Promise<AuthResult> {
  if (!env.DB) {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'Shared trips storage is unavailable.' },
        { status: 503, corsOrigin },
      ),
    };
  }

  const url = new URL(request.url);
  if (url.searchParams.has('token')) {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'Tokens must be sent in the Authorization header, never in the URL.' },
        { status: 400, corsOrigin },
      ),
    };
  }

  const token = extractBearerToken(request);
  if (!token) {
    return {
      ok: false,
      response: jsonResponse(
        { error: 'Authorization bearer token is required.' },
        { status: 401, corsOrigin },
      ),
    };
  }

  const tokenHash = await sha256Hex(token);

  const ownerRow = await env.DB.prepare(
    'SELECT id, rev, media_bytes FROM shared_trips WHERE owner_token_hash = ? AND deleted_at IS NULL LIMIT 1',
  )
    .bind(tokenHash)
    .first<{ id: string; rev: number; media_bytes: number }>();

  if (ownerRow) {
    return {
      ok: true,
      auth: {
        tripId: ownerRow.id,
        role: 'owner',
        rev: Number(ownerRow.rev),
        mediaBytes: Number(ownerRow.media_bytes),
      },
    };
  }

  const linkRow = await env.DB.prepare(
    `SELECT t.id, t.rev, t.media_bytes, l.role
     FROM share_links l
     INNER JOIN shared_trips t ON t.id = l.trip_id
     WHERE l.token_hash = ? AND l.revoked_at IS NULL AND t.deleted_at IS NULL
     LIMIT 1`,
  )
    .bind(tokenHash)
    .first<{ id: string; rev: number; media_bytes: number; role: 'editor' | 'viewer' }>();

  if (linkRow) {
    return {
      ok: true,
      auth: {
        tripId: linkRow.id,
        role: linkRow.role,
        rev: Number(linkRow.rev),
        mediaBytes: Number(linkRow.media_bytes),
      },
    };
  }

  // Identical 404 for unknown, revoked, and deleted tokens so existence is not leaked.
  return {
    ok: false,
    response: jsonResponse({ error: 'Shared trip not found.' }, { status: 404, corsOrigin }),
  };
}

export function requireOwner(auth: SharedAuthContext, corsOrigin: string | null): Response | null {
  if (auth.role !== 'owner') {
    return jsonResponse(
      { error: 'Only the trip owner can perform this action.' },
      { status: 403, corsOrigin },
    );
  }
  return null;
}

export function requireEditorOrOwner(
  auth: SharedAuthContext,
  corsOrigin: string | null,
): Response | null {
  if (auth.role === 'viewer') {
    return jsonResponse({ error: 'This link has read-only access.' }, { status: 403, corsOrigin });
  }
  return null;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}

export async function signMediaPath(key: string, exp: number, secret: string): Promise<string> {
  const cryptoKey = await importHmacKey(secret);
  const signature = await crypto.subtle.sign(
    'HMAC',
    cryptoKey,
    textEncoder.encode(`${key}:${exp}`),
  );
  return bytesToBase64Url(new Uint8Array(signature));
}

export async function verifyMediaSignature(
  key: string,
  exp: number,
  sig: string,
  secret: string,
): Promise<boolean> {
  const expected = await signMediaPath(key, exp, secret);
  const actualBytes = textEncoder.encode(sig);
  const expectedBytes = textEncoder.encode(expected);
  if (actualBytes.byteLength !== expectedBytes.byteLength) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < expectedBytes.byteLength; i += 1) {
    diff |= actualBytes[i] ^ expectedBytes[i];
  }
  return diff === 0;
}

export async function countActiveMediaForPlace(
  db: D1Database,
  tripId: string,
  placeId: string,
  excludeMediaIds: ReadonlySet<string> = new Set(),
): Promise<number> {
  const entityRows = await db
    .prepare(
      `SELECT id FROM entities
       WHERE trip_id = ? AND kind = 'media' AND deleted = 0 AND json_extract(data, '$.placeId') = ?`,
    )
    .bind(tripId, placeId)
    .all<{ id: string }>();

  const objectRows = await db
    .prepare('SELECT media_id FROM media_objects WHERE trip_id = ? AND place_id = ?')
    .bind(tripId, placeId)
    .all<{ media_id: string }>();

  const ids = new Set<string>();
  for (const row of entityRows.results) {
    if (!excludeMediaIds.has(row.id)) {
      ids.add(row.id);
    }
  }
  for (const row of objectRows.results) {
    if (!excludeMediaIds.has(row.media_id)) {
      ids.add(row.media_id);
    }
  }
  return ids.size;
}

export async function deleteR2Prefix(bucket: R2Bucket, prefix: string): Promise<void> {
  let cursor: string | undefined;
  while (true) {
    const listed = await bucket.list(cursor ? { prefix, cursor } : { prefix });
    const keys = listed.objects.map((object) => object.key);
    if (keys.length > 0) {
      await bucket.delete(keys);
    }
    if (!listed.truncated) {
      break;
    }
    cursor = listed.cursor;
  }
}
