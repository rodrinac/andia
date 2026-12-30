import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { handleRequest } from './index.ts';
import {
  BUCKET_MEDIA_WARN_BYTES,
  MAX_BUCKET_MEDIA_BYTES,
  MAX_ENTITY_BYTES,
  MAX_PHOTO_BYTES,
  MAX_THUMB_BYTES,
  MAX_TRIP_MEDIA_BYTES,
  SIGNED_URL_TTL_SECONDS,
} from './shared-auth.ts';
import type { WorkerCache, WorkerDeps, WorkerRuntimeEnv } from './types.ts';

const MIGRATION_SQL = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../migrations/0001_shared_trips.sql'),
  'utf8',
);

type SqlValue = string | number | bigint | Uint8Array | null;

function createSqliteD1(): { db: D1Database; raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON;');
  raw.exec(MIGRATION_SQL);

  function execute(sql: string, params: SqlValue[]) {
    const stmt = raw.prepare(sql);
    const trimmed = sql.trim().toUpperCase();
    const returnsRows =
      trimmed.startsWith('SELECT') || trimmed.startsWith('WITH') || trimmed.includes('RETURNING');
    if (returnsRows) {
      const results = stmt.all(...params) as Record<string, unknown>[];
      return {
        results,
        success: true,
        meta: { changes: 0 },
      };
    }
    const info = stmt.run(...params);
    return {
      results: [] as Record<string, unknown>[],
      success: true,
      meta: { changes: Number(info.changes) },
    };
  }

  function makePrepared(sql: string, bound: SqlValue[] = []) {
    return {
      _sql: sql,
      _bound: bound,
      bind(...values: unknown[]) {
        for (const value of values) {
          assert.notEqual(value, undefined, `D1 bind received undefined for SQL: ${sql}`);
        }
        return makePrepared(sql, values as SqlValue[]);
      },
      async first<T = unknown>(): Promise<T | null> {
        const res = execute(sql, bound);
        return (res.results[0] as T | undefined) ?? null;
      },
      async all<T = unknown>() {
        const res = execute(sql, bound);
        return {
          ...res,
          results: res.results as T[],
        };
      },
      async run() {
        return execute(sql, bound);
      },
    };
  }

  const db = {
    prepare(sql: string) {
      return makePrepared(sql);
    },
    async batch(statements: Array<{ _sql: string; _bound: SqlValue[] }>) {
      raw.exec('BEGIN IMMEDIATE;');
      try {
        const out = [];
        for (const statement of statements) {
          out.push(execute(statement._sql, statement._bound));
        }
        raw.exec('COMMIT;');
        return out;
      } catch (error) {
        raw.exec('ROLLBACK;');
        throw error;
      }
    },
  } as unknown as D1Database;

  return { db, raw };
}

type StoredR2Object = {
  bytes: Uint8Array;
  contentType: string;
};

function createMemoryR2(): { bucket: R2Bucket; objects: Map<string, StoredR2Object> } {
  const objects = new Map<string, StoredR2Object>();

  const bucket = {
    async put(
      key: string,
      value: ArrayBuffer | Uint8Array | ReadableStream | string,
      options?: { httpMetadata?: { contentType?: string } },
    ) {
      let bytes: Uint8Array;
      if (value instanceof Uint8Array) {
        bytes = new Uint8Array(value);
      } else if (value instanceof ArrayBuffer) {
        bytes = new Uint8Array(value.slice(0));
      } else if (typeof value === 'string') {
        bytes = new TextEncoder().encode(value);
      } else {
        const reader = value.getReader();
        const chunks: Uint8Array[] = [];
        let total = 0;
        while (true) {
          const { done, value: chunk } = await reader.read();
          if (done) break;
          if (!chunk) continue;
          chunks.push(chunk);
          total += chunk.byteLength;
        }
        bytes = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.byteLength;
        }
      }
      objects.set(key, {
        bytes,
        contentType: options?.httpMetadata?.contentType ?? 'application/octet-stream',
      });
      return { key, size: bytes.byteLength };
    },
    async get(key: string) {
      const stored = objects.get(key);
      if (!stored) return null;
      return {
        key,
        size: stored.bytes.byteLength,
        httpMetadata: { contentType: stored.contentType },
        body: new Blob([stored.bytes]).stream(),
      };
    },
    async delete(keys: string | string[]) {
      const list = Array.isArray(keys) ? keys : [keys];
      for (const key of list) {
        objects.delete(key);
      }
    },
    async list(options?: { prefix?: string; cursor?: string }) {
      const prefix = options?.prefix ?? '';
      const matched = [...objects.keys()]
        .filter((key) => key.startsWith(prefix))
        .sort()
        .map((key) => ({ key, size: objects.get(key)!.bytes.byteLength }));
      return {
        objects: matched,
        truncated: false,
        cursor: undefined,
      };
    },
  } as unknown as R2Bucket;

  return { bucket, objects };
}

function createMemoryCache(): WorkerCache & { size: () => number } {
  const store = new Map<string, Response>();
  return {
    async match(key) {
      const url = typeof key === 'string' ? key : key.url;
      const found = store.get(url);
      return found ? found.clone() : undefined;
    },
    async put(key, response) {
      const url = typeof key === 'string' ? key : key.url;
      store.set(url, response.clone());
    },
    size: () => store.size,
  };
}

function createContext(): { ctx: ExecutionContext; pending: Promise<unknown>[] } {
  const pending: Promise<unknown>[] = [];
  const ctx = {
    waitUntil(promise: Promise<unknown>) {
      pending.push(promise);
    },
    passThroughOnException() {},
  } as unknown as ExecutionContext;
  return { ctx, pending };
}

function createEnv(overrides: Partial<WorkerRuntimeEnv> = {}): WorkerRuntimeEnv {
  return {
    APP_VERSION: '1.0.0',
    CORS_ALLOW_ORIGIN: 'https://andia.expo.app',
    AI_MODEL: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    RATE_LIMITER: {
      limit: async () => ({ success: true }),
    } as unknown as RateLimit,
    AI_RATE_LIMITER: {
      limit: async () => ({ success: true }),
    } as unknown as RateLimit,
    AI: {
      run: async () => ({
        response: {
          summary: 'Arrive early to beat the crowds.',
          bestTime: '08:30 before tour buses arrive.',
          nearbyFood: 'Grab espresso at a side-street bar.',
          transitTip: 'Take Metro Line B to Colosseo.',
          localEtiquette: 'Dress comfortably and carry water.',
        },
      }),
    } as unknown as Ai,
    ...overrides,
  };
}

function assertSecurityHeaders(res: Response): void {
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(res.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains');
  assert.equal(
    res.headers.get('content-security-policy'),
    "default-src 'none'; frame-ancestors 'none'",
  );
}

describe('andia worker', () => {
  it('serves GET /health with exact CORS and baseline security headers', async () => {
    const { ctx } = createContext();
    const res = await handleRequest(
      new Request('https://andia.workers.dev/health'),
      createEnv(),
      ctx,
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://andia.expo.app');
    assert.equal(res.headers.get('vary'), 'Origin');
    assertSecurityHeaders(res);
    assert.deepEqual(await res.json(), { status: 'ok', version: '1.0.0' });
  });

  it('rejects POST /health with 405, unknown routes with 404, and path traversal with 400', async () => {
    const { ctx } = createContext();
    const env = createEnv();

    const methodRes = await handleRequest(
      new Request('https://andia.workers.dev/health', { method: 'POST' }),
      env,
      ctx,
    );
    assert.equal(methodRes.status, 405);
    assertSecurityHeaders(methodRes);

    const notFoundRes = await handleRequest(
      new Request('https://andia.workers.dev/api/unknown'),
      env,
      ctx,
    );
    assert.equal(notFoundRes.status, 404);
    assertSecurityHeaders(notFoundRes);

    const traversalRes = await handleRequest(
      new Request('https://andia.workers.dev/api/..%2f..%2fetc/passwd'),
      env,
      ctx,
    );
    assert.equal(traversalRes.status, 400);
    assertSecurityHeaders(traversalRes);
  });

  it('handles OPTIONS preflight requests with baseline security headers', async () => {
    const { ctx } = createContext();
    const res = await handleRequest(
      new Request('https://andia.workers.dev/api/places/search', { method: 'OPTIONS' }),
      createEnv(),
      ctx,
    );
    assert.equal(res.status, 204);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://andia.expo.app');
    assert.equal(
      res.headers.get('access-control-allow-methods'),
      'GET, POST, PUT, DELETE, OPTIONS',
    );
    assert.equal(
      res.headers.get('access-control-allow-headers'),
      'Content-Type, Authorization, X-Place-Id',
    );
    assertSecurityHeaders(res);
  });

  it('validates, normalizes, and caches GET /api/places/search', async () => {
    const cache = createMemoryCache();
    let upstreamCalls = 0;
    const deps: WorkerDeps = {
      cache,
      fetchImpl: async () => {
        upstreamCalls += 1;
        return new Response(
          JSON.stringify([
            {
              place_id: 101,
              lat: '41.890210',
              lon: '12.492231',
              name: 'Colosseum',
              display_name: 'Colosseum, Piazza del Colosseo, Rome, Italy',
              address: { road: 'Piazza del Colosseo', city: 'Rome', country: 'Italy' },
            },
            {
              place_id: 102,
              lat: 'not-a-number',
              lon: '12.4',
              name: 'Broken',
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    };

    const env = createEnv();
    const { ctx, pending } = createContext();

    const badQuery = await handleRequest(
      new Request('https://andia.workers.dev/api/places/search?q=Colosseum&extra=1'),
      env,
      ctx,
      deps,
    );
    assert.equal(badQuery.status, 400);
    assertSecurityHeaders(badQuery);

    const req = () =>
      new Request('https://andia.workers.dev/api/places/search?q=Colosseum&city=Rome', {
        headers: { 'CF-Connecting-IP': '203.0.113.10' },
      });

    const first = await handleRequest(req(), env, ctx, deps);
    await Promise.all(pending);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('cache-control'), 'public, max-age=86400');
    assert.equal(first.headers.get('x-andia-cache'), 'MISS');
    assert.equal(first.headers.get('access-control-allow-origin'), 'https://andia.expo.app');
    assertSecurityHeaders(first);
    const firstJson = (await first.json()) as { results: Array<{ name: string; city?: string }> };
    assert.equal(firstJson.results.length, 1);
    assert.equal(firstJson.results[0].name, 'Colosseum');
    assert.equal(firstJson.results[0].city, 'Rome');

    const storedCacheEntry = await cache.match(
      'https://andia.workers.dev/__cache/places-search?q=colosseum%2C+rome&limit=5',
    );
    assert.ok(storedCacheEntry);
    assertSecurityHeaders(storedCacheEntry);
    assert.equal(storedCacheEntry.headers.get('access-control-allow-origin'), null);

    const second = await handleRequest(req(), env, ctx, deps);
    assert.equal(second.status, 200);
    assert.equal(second.headers.get('cache-control'), 'public, max-age=86400');
    assert.equal(second.headers.get('x-andia-cache'), 'HIT');
    assert.equal(second.headers.get('access-control-allow-origin'), 'https://andia.expo.app');
    assertSecurityHeaders(second);
    assert.equal(upstreamCalls, 1);

    // Pre-existing edge cache entries created without security headers still get hardened on HIT.
    const legacyCache = createMemoryCache();
    await legacyCache.put(
      'https://andia.workers.dev/__cache/places-search?q=colosseum%2C+rome&limit=5',
      new Response(JSON.stringify({ results: firstJson.results }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=86400',
        },
      }),
    );
    const legacyHit = await handleRequest(req(), env, ctx, { ...deps, cache: legacyCache });
    assert.equal(legacyHit.status, 200);
    assert.equal(legacyHit.headers.get('x-andia-cache'), 'HIT');
    assertSecurityHeaders(legacyHit);
  });

  it('returns cached AI place tips and fails closed with 503 if AI_RATE_LIMITER is missing', async () => {
    const cache = createMemoryCache();
    let aiCalls = 0;
    const env = createEnv({
      AI: {
        run: async () => {
          aiCalls += 1;
          return {
            response: JSON.stringify({
              summary: 'Iconic amphitheater in central Rome.',
              bestTime: 'Early morning right at opening.',
              nearbyFood: 'Try pizza al taglio in Monti.',
              transitTip: 'Metro B stops right outside.',
              localEtiquette: 'Bring a refillable water bottle.',
            }),
          };
        },
      } as unknown as Ai,
    });

    const makeReq = () =>
      new Request('https://andia.workers.dev/api/ai/place-tips', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.11',
        },
        body: JSON.stringify({
          title: 'Colosseum',
          city: 'Rome',
          category: 'attraction',
          date: '2026-04-12',
        }),
      });

    const { ctx, pending } = createContext();
    const first = await handleRequest(makeReq(), env, ctx, { cache });
    await Promise.all(pending);
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('x-andia-cache'), 'MISS');
    assertSecurityHeaders(first);
    assert.equal(aiCalls, 1);

    const second = await handleRequest(makeReq(), env, ctx, { cache });
    assert.equal(second.status, 200);
    assert.equal(second.headers.get('x-andia-cache'), 'HIT');
    assertSecurityHeaders(second);
    assert.equal(aiCalls, 1);

    const unboundEnv = createEnv({ AI_RATE_LIMITER: undefined });
    const failClosed = await handleRequest(makeReq(), unboundEnv, ctx);
    assert.equal(failClosed.status, 503);
    assertSecurityHeaders(failClosed);
  });

  it('returns 429 with Retry-After when AI_RATE_LIMITER blocks a request', async () => {
    const env = createEnv({
      AI_RATE_LIMITER: {
        limit: async () => ({ success: false }),
      } as unknown as RateLimit,
    });
    const { ctx } = createContext();
    const res = await handleRequest(
      new Request('https://andia.workers.dev/api/ai/place-tips', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.12',
        },
        body: JSON.stringify({
          title: 'Pantheon',
          city: 'Rome',
          category: 'attraction',
        }),
      }),
      env,
      ctx,
    );
    assert.equal(res.status, 429);
    assert.equal(res.headers.get('retry-after'), '60');
    assertSecurityHeaders(res);
    const body = (await res.json()) as { parameters?: { retry_after?: number } };
    assert.equal(body.parameters?.retry_after, 60);
  });

  it('generates structured album captions via POST /api/ai/album-captions', async () => {
    const env = createEnv({
      AI: {
        run: async () => ({
          response: {
            albumTitle: 'Sunlit Rome & Naples',
            journalBlurb: 'Golden afternoons, warm espresso, and unforgettable views.',
            instagramCaption: 'Four days of pasta, cobblestones, and late-night gelato.',
            hashtags: ['RomeTrip', '#NaplesItaly'],
            slideCaptions: [{ stopTitle: 'Colosseum', caption: 'First morning light.' }],
          },
        }),
      } as unknown as Ai,
    });
    const { ctx } = createContext();
    const res = await handleRequest(
      new Request('https://andia.workers.dev/api/ai/album-captions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '203.0.113.13',
        },
        body: JSON.stringify({
          tripTitle: 'Italy 2026',
          destinations: ['Rome', 'Naples'],
          tone: 'warm',
          stops: [{ title: 'Colosseum', city: 'Rome', category: 'attraction' }],
        }),
      }),
      env,
      ctx,
    );
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assertSecurityHeaders(res);
    const body = (await res.json()) as { albumTitle: string; hashtags: string[] };
    assert.equal(body.albumTitle, 'Sunlit Rome & Naples');
    assert.deepEqual(body.hashtags, ['#RomeTrip', '#NaplesItaly']);
  });
});

function createSharedTestContext(overrides: Partial<WorkerRuntimeEnv> = {}) {
  const { db, raw } = createSqliteD1();
  const { bucket, objects } = createMemoryR2();
  const env = createEnv({
    DB: db,
    MEDIA_BUCKET: bucket,
    UPLOAD_RATE_LIMITER: {
      limit: async () => ({ success: true }),
    } as unknown as RateLimit,
    MEDIA_URL_SECRET: 'test-media-signing-secret-0123456789abcdef',
    ...overrides,
  });
  let currentNow = Date.UTC(2026, 11, 29, 21, 0, 0);
  const deps: WorkerDeps = {
    now: () => currentNow,
  };
  return {
    db,
    raw,
    bucket,
    objects,
    env,
    deps,
    advanceSeconds(seconds: number) {
      currentNow += seconds * 1000;
    },
  };
}

function ipHeaders(ip = '203.0.113.50', extra: Record<string, string> = {}): HeadersInit {
  return {
    'CF-Connecting-IP': ip,
    ...extra,
  };
}

function bearerHeaders(
  token: string,
  ip = '203.0.113.50',
  extra: Record<string, string> = {},
): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    'CF-Connecting-IP': ip,
    ...extra,
  };
}

async function createSampleTrip(
  env: WorkerRuntimeEnv,
  deps: WorkerDeps,
): Promise<{ tripId: string; shareToken: string; ownerToken: string; rev: number }> {
  const { ctx } = createContext();
  const res = await handleRequest(
    new Request('https://andia.workers.dev/api/shared', {
      method: 'POST',
      headers: ipHeaders('203.0.113.50', { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        author: 'Drigo',
        entities: [
          {
            kind: 'trip',
            id: 'trip-1',
            data: { title: 'Lisbon Weekend', startDate: '2026-05-01', endDate: '2026-05-03' },
          },
          {
            kind: 'place',
            id: 'place-1',
            data: { tripId: 'trip-1', title: 'Alfama', date: '2026-05-01', sequenceOrder: 0 },
          },
        ],
      }),
    }),
    env,
    ctx,
    deps,
  );
  assert.equal(res.status, 201);
  assertSecurityHeaders(res);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  return (await res.json()) as {
    tripId: string;
    shareToken: string;
    ownerToken: string;
    rev: number;
  };
}

describe('andia shared trips API (#125)', () => {
  it('creates a shared trip with 128-bit tokens and stores only SHA-256 hashes in D1', async () => {
    const { raw, env, deps } = createSharedTestContext();
    const created = await createSampleTrip(env, deps);

    assert.equal(created.rev, 1);
    assert.match(created.shareToken, /^[A-Za-z0-9_-]{22}$/);
    assert.match(created.ownerToken, /^[A-Za-z0-9_-]{22}$/);
    assert.notEqual(created.shareToken, created.ownerToken);

    const tripRow = raw
      .prepare('SELECT id, owner_token_hash, rev, media_bytes FROM shared_trips WHERE id = ?')
      .get(created.tripId) as { id: string; owner_token_hash: string; rev: number };
    assert.equal(tripRow.rev, 1);
    assert.match(tripRow.owner_token_hash, /^[0-9a-f]{64}$/);
    assert.notEqual(tripRow.owner_token_hash, created.ownerToken);

    const linkRow = raw
      .prepare('SELECT token_hash, role FROM share_links WHERE trip_id = ?')
      .get(created.tripId) as { token_hash: string; role: string };
    assert.equal(linkRow.role, 'editor');
    assert.match(linkRow.token_hash, /^[0-9a-f]{64}$/);
    assert.notEqual(linkRow.token_hash, created.shareToken);
  });

  it('rejects oversized entities (>16 KB) and rate-limited trip creation', async () => {
    const { env, deps } = createSharedTestContext();
    const { ctx } = createContext();

    const oversizedRes = await handleRequest(
      new Request('https://andia.workers.dev/api/shared', {
        method: 'POST',
        headers: ipHeaders('203.0.113.51', { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          entities: [
            {
              kind: 'trip',
              id: 'trip-1',
              data: { title: 'Big', notes: 'x'.repeat(MAX_ENTITY_BYTES) },
            },
          ],
        }),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(oversizedRes.status, 413);
    assertSecurityHeaders(oversizedRes);

    const limitedEnv = createSharedTestContext({
      RATE_LIMITER: {
        limit: async () => ({ success: false }),
      } as unknown as RateLimit,
    }).env;
    const limitedRes = await handleRequest(
      new Request('https://andia.workers.dev/api/shared', {
        method: 'POST',
        headers: ipHeaders('203.0.113.52', { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          entities: [{ kind: 'trip', id: 'trip-1', data: { title: 'Rate Limited' } }],
        }),
      }),
      limitedEnv,
      ctx,
      deps,
    );
    assert.equal(limitedRes.status, 429);
    assertSecurityHeaders(limitedRes);
  });

  it('enforces Bearer auth, rejects ?token=, returns identical 404 for unknown/revoked tokens, and guards owner routes', async () => {
    const { env, deps } = createSharedTestContext();
    const { ctx } = createContext();
    const created = await createSampleTrip(env, deps);

    const missingAuth = await handleRequest(
      new Request('https://andia.workers.dev/api/shared'),
      env,
      ctx,
      deps,
    );
    assert.equal(missingAuth.status, 401);
    assertSecurityHeaders(missingAuth);

    const queryToken = await handleRequest(
      new Request(`https://andia.workers.dev/api/shared?token=${created.shareToken}`),
      env,
      ctx,
      deps,
    );
    assert.equal(queryToken.status, 400);
    assertSecurityHeaders(queryToken);

    const shareRotate = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/links/rotate', {
        method: 'POST',
        headers: bearerHeaders(created.shareToken),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(shareRotate.status, 403);

    const shareRevoke = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/links', {
        method: 'DELETE',
        headers: bearerHeaders(created.shareToken),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(shareRevoke.status, 403);

    const shareDelete = await handleRequest(
      new Request('https://andia.workers.dev/api/shared', {
        method: 'DELETE',
        headers: bearerHeaders(created.shareToken),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(shareDelete.status, 403);

    const unknownRes = await handleRequest(
      new Request('https://andia.workers.dev/api/shared', {
        headers: bearerHeaders('AAAAAAAAAAAAAAAAAAAAAA'),
      }),
      env,
      ctx,
      deps,
    );
    const unknownBody = await unknownRes.json();

    const revokeRes = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/links', {
        method: 'DELETE',
        headers: bearerHeaders(created.ownerToken),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(revokeRes.status, 200);

    const revokedRes = await handleRequest(
      new Request('https://andia.workers.dev/api/shared', {
        headers: bearerHeaders(created.shareToken),
      }),
      env,
      ctx,
      deps,
    );
    const revokedBody = await revokedRes.json();
    assert.equal(unknownRes.status, 404);
    assert.equal(revokedRes.status, 404);
    assert.deepEqual(revokedBody, unknownBody);

    // Owner still has access after revoking share links.
    const ownerRead = await handleRequest(
      new Request('https://andia.workers.dev/api/shared', {
        headers: bearerHeaders(created.ownerToken),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(ownerRead.status, 200);
    const snapshot = (await ownerRead.json()) as {
      role: string;
      hasActiveShareLink: boolean;
      entities: unknown[];
    };
    assert.equal(snapshot.role, 'owner');
    assert.equal(snapshot.hasActiveShareLink, false);
    assert.equal(snapshot.entities.length, 2);
  });

  it('syncs changes transactionally with LWW arrival order, tombstones, pagination boundaries, and 4-media-per-stop cap', async () => {
    const { env, deps } = createSharedTestContext();
    const { ctx } = createContext();
    const created = await createSampleTrip(env, deps);

    const push1 = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/changes', {
        method: 'POST',
        headers: bearerHeaders(created.shareToken, '203.0.113.53', {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          author: 'Ana',
          changes: [
            { kind: 'place', id: 'place-1', data: { title: 'Alfama Old' } },
            { kind: 'place', id: 'place-1', data: { title: 'Alfama Updated' } },
            { kind: 'place', id: 'place-2', data: { title: 'Belem Tower' } },
          ],
        }),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(push1.status, 200);
    const push1Body = (await push1.json()) as {
      rev: number;
      entities: Array<{ id: string; data: { title: string } | null }>;
    };
    assert.equal(push1Body.rev, 2);
    assert.equal(push1Body.entities.length, 2);
    assert.equal(push1Body.entities.find((e) => e.id === 'place-1')?.data?.title, 'Alfama Updated');

    // Add 4 media items to place-1, then verify the 5th is rejected with 409.
    const pushMedia = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/changes', {
        method: 'POST',
        headers: bearerHeaders(created.shareToken, '203.0.113.53', {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          author: 'Ana',
          changes: ['m1', 'm2', 'm3', 'm4'].map((id) => ({
            kind: 'media',
            id,
            data: { placeId: 'place-1', type: 'photo' },
          })),
        }),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(pushMedia.status, 200);

    const pushFifth = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/changes', {
        method: 'POST',
        headers: bearerHeaders(created.shareToken, '203.0.113.53', {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          author: 'Ana',
          changes: [{ kind: 'media', id: 'm5', data: { placeId: 'place-1', type: 'photo' } }],
        }),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(pushFifth.status, 409);

    // Tombstone place-2 and verify revision pagination never splits a revision.
    const deletePlace2 = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/changes', {
        method: 'POST',
        headers: bearerHeaders(created.ownerToken, '203.0.113.53', {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          author: 'Drigo',
          changes: [{ kind: 'place', id: 'place-2', deleted: true }],
        }),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(deletePlace2.status, 200);

    const page1 = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/changes?since=2&limit=1', {
        headers: bearerHeaders(created.ownerToken),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(page1.status, 200);
    const page1Body = (await page1.json()) as {
      hasMore: boolean;
      nextSince: number;
      changes: Array<{ rev: number; id: string }>;
    };
    // All 4 media entities from rev 3 are returned atomically even with limit=1.
    assert.equal(page1Body.changes.length, 4);
    assert.ok(page1Body.changes.every((entry) => entry.rev === 3));
    assert.equal(page1Body.nextSince, 3);
    assert.equal(page1Body.hasMore, true);

    const page2 = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/changes?since=3&limit=10', {
        headers: bearerHeaders(created.ownerToken),
      }),
      env,
      ctx,
      deps,
    );
    const page2Body = (await page2.json()) as {
      hasMore: boolean;
      changes: Array<{ id: string; deleted: boolean }>;
    };
    assert.equal(page2Body.hasMore, false);
    assert.deepEqual(
      page2Body.changes.map((c) => [c.id, c.deleted]),
      [['place-2', true]],
    );
  });

  it('rotates share links immediately and prevents raw tokens/secrets from appearing in logs', async () => {
    const { env, deps } = createSharedTestContext();
    const { ctx } = createContext();
    const logs: string[] = [];
    const origLog = console.log;
    const origError = console.error;
    console.log = (...args: unknown[]) => logs.push(args.map(String).join(' '));
    console.error = (...args: unknown[]) => logs.push(args.map(String).join(' '));

    try {
      const created = await createSampleTrip(env, deps);
      const rotatedRes = await handleRequest(
        new Request('https://andia.workers.dev/api/shared/links/rotate', {
          method: 'POST',
          headers: bearerHeaders(created.ownerToken),
        }),
        env,
        ctx,
        deps,
      );
      assert.equal(rotatedRes.status, 200);
      const rotated = (await rotatedRes.json()) as { shareToken: string };
      assert.notEqual(rotated.shareToken, created.shareToken);

      const oldRes = await handleRequest(
        new Request('https://andia.workers.dev/api/shared', {
          headers: bearerHeaders(created.shareToken),
        }),
        env,
        ctx,
        deps,
      );
      assert.equal(oldRes.status, 404);

      const newRes = await handleRequest(
        new Request('https://andia.workers.dev/api/shared', {
          headers: bearerHeaders(rotated.shareToken),
        }),
        env,
        ctx,
        deps,
      );
      assert.equal(newRes.status, 200);

      const joinedLogs = logs.join('\n');
      assert.ok(!joinedLogs.includes(created.shareToken));
      assert.ok(!joinedLogs.includes(created.ownerToken));
      assert.ok(!joinedLogs.includes(rotated.shareToken));
      assert.ok(!joinedLogs.includes(env.MEDIA_URL_SECRET!));
    } finally {
      console.log = origLog;
      console.error = origError;
    }
  });
});

describe('andia shared media API (#126)', () => {
  const PNG_HEADER = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

  function makeJpegBytes(length = 8): Uint8Array {
    const out = new Uint8Array(Math.max(length, 3));
    out[0] = 0xff;
    out[1] = 0xd8;
    out[2] = 0xff;
    return out;
  }

  function makePngBytes(length = 8): Uint8Array {
    const out = new Uint8Array(Math.max(length, PNG_HEADER.length));
    out.set(PNG_HEADER, 0);
    return out;
  }

  function makeWebpBytes(): Uint8Array {
    const out = new Uint8Array(12);
    out.set(new TextEncoder().encode('RIFF'), 0);
    out.set(new TextEncoder().encode('WEBP'), 8);
    return out;
  }

  function makeHeicBytes(brand = 'heic'): Uint8Array {
    const out = new Uint8Array(24);
    out[3] = 24;
    out.set(new TextEncoder().encode('ftyp'), 4);
    out.set(new TextEncoder().encode(brand), 8);
    return out;
  }

  it('uploads original and thumb, signs URLs, serves binary media with security headers, and guards tampering/expiry', async () => {
    const { env, deps, objects, advanceSeconds } = createSharedTestContext();
    const { ctx } = createContext();
    const created = await createSampleTrip(env, deps);
    const photoBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
    const thumbBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 5, 6]);

    const uploadOrig = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/media-1', {
        method: 'PUT',
        headers: bearerHeaders(created.shareToken, '203.0.113.60', {
          'Content-Type': 'image/jpeg',
          'Content-Length': String(photoBytes.byteLength),
          'X-Place-Id': 'place-1',
        }),
        body: photoBytes,
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(uploadOrig.status, 200);
    assertSecurityHeaders(uploadOrig);
    const uploadOrigBody = (await uploadOrig.json()) as { tripMediaBytes: number };
    assert.equal(uploadOrigBody.tripMediaBytes, photoBytes.byteLength);

    // Re-uploading the same variant replaces byte count instead of double-counting.
    const reuploadOrig = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/media-1', {
        method: 'PUT',
        headers: bearerHeaders(created.shareToken, '203.0.113.60', {
          'Content-Type': 'image/jpeg',
          'Content-Length': String(photoBytes.byteLength),
          'X-Place-Id': 'place-1',
        }),
        body: photoBytes,
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(reuploadOrig.status, 200);
    const reuploadBody = (await reuploadOrig.json()) as { tripMediaBytes: number };
    assert.equal(reuploadBody.tripMediaBytes, photoBytes.byteLength);

    const uploadThumb = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/media-1/thumb', {
        method: 'PUT',
        headers: bearerHeaders(created.shareToken, '203.0.113.60', {
          'Content-Type': 'image/jpeg',
          'Content-Length': String(thumbBytes.byteLength),
          'X-Place-Id': 'place-1',
        }),
        body: thumbBytes,
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(uploadThumb.status, 200);
    const thumbBody = (await uploadThumb.json()) as { tripMediaBytes: number };
    assert.equal(thumbBody.tripMediaBytes, photoBytes.byteLength + thumbBytes.byteLength);
    assert.equal(objects.size, 2);

    const urlsRes = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/urls', {
        method: 'POST',
        headers: bearerHeaders(created.shareToken, '203.0.113.60', {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({ mediaIds: ['media-1'] }),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(urlsRes.status, 200);
    const urlsBody = (await urlsRes.json()) as {
      urls: Record<string, { originalUrl: string | null; thumbUrl: string | null }>;
    };
    const originalUrl = urlsBody.urls['media-1']?.originalUrl;
    assert.ok(originalUrl);
    assert.ok(!originalUrl.includes(created.shareToken));

    const logs: string[] = [];
    const origLog = console.log;
    console.log = (...args: unknown[]) => logs.push(args.map(String).join(' '));
    let downloadRes: Response;
    try {
      downloadRes = await handleRequest(new Request(originalUrl), env, ctx, deps);
    } finally {
      console.log = origLog;
    }
    assert.equal(downloadRes.status, 200);
    assert.equal(downloadRes.headers.get('content-type'), 'image/jpeg');
    assert.equal(downloadRes.headers.get('cache-control'), 'private, max-age=600');
    assert.equal(downloadRes.headers.get('cross-origin-resource-policy'), 'cross-origin');
    assert.equal(downloadRes.headers.get('access-control-allow-origin'), 'https://andia.expo.app');
    assertSecurityHeaders(downloadRes);
    assert.deepEqual(new Uint8Array(await downloadRes.arrayBuffer()), photoBytes);
    assert.ok(!logs.join('\n').includes('media-1'));

    const tamperedUrl = `${originalUrl}a`;
    const tamperedRes = await handleRequest(new Request(tamperedUrl), env, ctx, deps);
    assert.equal(tamperedRes.status, 403);

    advanceSeconds(SIGNED_URL_TTL_SECONDS + 1);
    const expiredRes = await handleRequest(new Request(originalUrl), env, ctx, deps);
    assert.equal(expiredRes.status, 403);
  });

  it('validates Content-Length, MIME type, size caps, trip/global quotas, 4-per-stop cap, and upload rate limits', async () => {
    const { raw, env, deps } = createSharedTestContext();
    const { ctx } = createContext();
    const created = await createSampleTrip(env, deps);

    const missingLength = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/m-bad', {
        method: 'PUT',
        headers: bearerHeaders(created.shareToken, '203.0.113.61', {
          'Content-Type': 'image/jpeg',
        }),
        body: new Uint8Array([1, 2, 3]),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(missingLength.status, 411);

    const badMime = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/m-bad', {
        method: 'PUT',
        headers: bearerHeaders(created.shareToken, '203.0.113.61', {
          'Content-Type': 'video/mp4',
          'Content-Length': '3',
        }),
        body: new Uint8Array([1, 2, 3]),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(badMime.status, 415);

    const tooBigPhoto = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/m-big', {
        method: 'PUT',
        headers: bearerHeaders(created.shareToken, '203.0.113.61', {
          'Content-Type': 'image/jpeg',
          'Content-Length': String(MAX_PHOTO_BYTES + 1),
        }),
        body: new Uint8Array([1]),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(tooBigPhoto.status, 413);

    const tooBigThumb = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/m-big/thumb', {
        method: 'PUT',
        headers: bearerHeaders(created.shareToken, '203.0.113.61', {
          'Content-Type': 'image/jpeg',
          'Content-Length': String(MAX_THUMB_BYTES + 1),
        }),
        body: new Uint8Array([1]),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(tooBigThumb.status, 413);

    // 4-per-stop cap enforced during upload.
    const png8 = makePngBytes(8);
    for (const id of ['p1', 'p2', 'p3', 'p4']) {
      const res = await handleRequest(
        new Request(`https://andia.workers.dev/api/shared/media/${id}`, {
          method: 'PUT',
          headers: bearerHeaders(created.shareToken, '203.0.113.61', {
            'Content-Type': 'image/png',
            'Content-Length': String(png8.byteLength),
            'X-Place-Id': 'place-1',
          }),
          body: png8,
        }),
        env,
        ctx,
        deps,
      );
      assert.equal(res.status, 200);
    }
    const fifthUpload = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/p5', {
        method: 'PUT',
        headers: bearerHeaders(created.shareToken, '203.0.113.61', {
          'Content-Type': 'image/png',
          'Content-Length': String(png8.byteLength),
          'X-Place-Id': 'place-1',
        }),
        body: png8,
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(fifthUpload.status, 409);

    // Trip quota 200 MB.
    raw
      .prepare('UPDATE shared_trips SET media_bytes = ? WHERE id = ?')
      .run(MAX_TRIP_MEDIA_BYTES - 2, created.tripId);
    const png16 = makePngBytes(16);
    const overTripQuota = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/p1', {
        method: 'PUT',
        headers: bearerHeaders(created.shareToken, '203.0.113.61', {
          'Content-Type': 'image/png',
          'Content-Length': String(png16.byteLength),
          'X-Place-Id': 'place-1',
        }),
        body: png16,
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(overTripQuota.status, 413);

    // Global quota 9 GB (decimal) logs warn at 80% and blocks at 100%.
    assert.equal(MAX_BUCKET_MEDIA_BYTES, 9_000_000_000);
    raw.prepare('UPDATE shared_trips SET media_bytes = 0 WHERE id = ?').run(created.tripId);
    raw
      .prepare(
        "INSERT INTO shared_trips (id, owner_token_hash, rev, media_bytes, created_at) VALUES ('other', '0000000000000000000000000000000000000000000000000000000000000000', 1, ?, '2026-12-29T00:00:00Z')",
      )
      .run(BUCKET_MEDIA_WARN_BYTES);

    const warnLogs: string[] = [];
    const errorLogs: string[] = [];
    const origLog = console.log;
    const origError = console.error;
    console.log = (...args: unknown[]) => warnLogs.push(args.map(String).join(' '));
    console.error = (...args: unknown[]) => errorLogs.push(args.map(String).join(' '));
    let warnUpload: Response;
    let overGlobalQuota: Response;
    try {
      warnUpload = await handleRequest(
        new Request('https://andia.workers.dev/api/shared/media/p6', {
          method: 'PUT',
          headers: bearerHeaders(created.shareToken, '203.0.113.61', {
            'Content-Type': 'image/png',
            'Content-Length': String(png8.byteLength),
            'X-Place-Id': 'place-2',
          }),
          body: png8,
        }),
        env,
        ctx,
        deps,
      );

      raw
        .prepare("UPDATE shared_trips SET media_bytes = ? WHERE id = 'other'")
        .run(MAX_BUCKET_MEDIA_BYTES - 1);
      overGlobalQuota = await handleRequest(
        new Request('https://andia.workers.dev/api/shared/media/p6', {
          method: 'PUT',
          headers: bearerHeaders(created.shareToken, '203.0.113.61', {
            'Content-Type': 'image/png',
            'Content-Length': String(png16.byteLength),
            'X-Place-Id': 'place-2',
          }),
          body: png16,
        }),
        env,
        ctx,
        deps,
      );
    } finally {
      console.log = origLog;
      console.error = origError;
    }
    assert.equal(warnUpload.status, 200);
    assert.ok(warnLogs.some((line) => line.includes('media_storage_warn_threshold')));
    assert.equal(overGlobalQuota.status, 507);
    assert.ok(errorLogs.some((line) => line.includes('media_storage_cap_reached')));

    // Upload rate limit.
    const limitedEnv = {
      ...env,
      UPLOAD_RATE_LIMITER: {
        limit: async () => ({ success: false }),
      } as unknown as RateLimit,
    };
    const rateLimited = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/p7', {
        method: 'PUT',
        headers: bearerHeaders(created.shareToken, '203.0.113.62', {
          'Content-Type': 'image/png',
          'Content-Length': '4',
        }),
        body: new Uint8Array(4),
      }),
      limitedEnv,
      ctx,
      deps,
    );
    assert.equal(rateLimited.status, 429);

    // Missing signing secret returns 503.
    const noSecretRes = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/urls', {
        method: 'POST',
        headers: bearerHeaders(created.shareToken, '203.0.113.62', {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({ mediaIds: ['p1'] }),
      }),
      { ...env, MEDIA_URL_SECRET: undefined },
      ctx,
      deps,
    );
    assert.equal(noSecretRes.status, 503);
  });

  it('validates image magic bytes and rejects spoofed or mismatched payloads (#148)', async () => {
    const { env, deps, objects } = createSharedTestContext();
    const { ctx } = createContext();
    const created = await createSampleTrip(env, deps);

    const htmlBytes = new TextEncoder().encode('<script>alert(1)</script>');
    const spoofedHtml = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/bad-html', {
        method: 'PUT',
        headers: bearerHeaders(created.shareToken, '203.0.113.64', {
          'Content-Type': 'image/jpeg',
          'Content-Length': String(htmlBytes.byteLength),
        }),
        body: htmlBytes,
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(spoofedHtml.status, 415);

    const truncatedBytes = new Uint8Array([0xff, 0xd8]);
    const truncatedJpeg = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/bad-trunc', {
        method: 'PUT',
        headers: bearerHeaders(created.shareToken, '203.0.113.64', {
          'Content-Type': 'image/jpeg',
          'Content-Length': String(truncatedBytes.byteLength),
        }),
        body: truncatedBytes,
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(truncatedJpeg.status, 415);

    const pngBytes = makePngBytes(12);
    const mismatchPngAsJpeg = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/bad-mismatch', {
        method: 'PUT',
        headers: bearerHeaders(created.shareToken, '203.0.113.64', {
          'Content-Type': 'image/jpeg',
          'Content-Length': String(pngBytes.byteLength),
        }),
        body: pngBytes,
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(mismatchPngAsJpeg.status, 415);
    assert.equal(objects.size, 0);

    const validSamples: Array<{ id: string; mime: string; bytes: Uint8Array }> = [
      { id: 'v-jpg', mime: 'image/jpeg', bytes: makeJpegBytes(8) },
      { id: 'v-png', mime: 'image/png', bytes: makePngBytes(12) },
      { id: 'v-webp', mime: 'image/webp', bytes: makeWebpBytes() },
      { id: 'v-heic', mime: 'image/heic', bytes: makeHeicBytes('mif1') },
    ];
    for (const sample of validSamples) {
      const upload = await handleRequest(
        new Request(`https://andia.workers.dev/api/shared/media/${sample.id}`, {
          method: 'PUT',
          headers: bearerHeaders(created.shareToken, '203.0.113.64', {
            'Content-Type': sample.mime,
            'Content-Length': String(sample.bytes.byteLength),
            'X-Place-Id': 'place-1',
          }),
          body: sample.bytes,
        }),
        env,
        ctx,
        deps,
      );
      assert.equal(upload.status, 200, `expected ${sample.mime} upload to succeed`);
    }

    const urlsRes = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/urls', {
        method: 'POST',
        headers: bearerHeaders(created.shareToken, '203.0.113.64', {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({ mediaIds: validSamples.map((s) => s.id) }),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(urlsRes.status, 200);
    const urlsBody = (await urlsRes.json()) as {
      urls: Record<string, { originalUrl: string | null }>;
    };
    for (const sample of validSamples) {
      const signed = urlsBody.urls[sample.id]?.originalUrl;
      assert.ok(signed);
      const dl = await handleRequest(new Request(signed), env, ctx, deps);
      assert.equal(dl.status, 200);
      assert.equal(dl.headers.get('content-type'), sample.mime);
    }
  });

  it('cleans up R2 objects and media_bytes on DELETE media, media tombstones, and DELETE /api/shared', async () => {
    const { raw, env, deps, objects } = createSharedTestContext();
    const { ctx } = createContext();
    const created = await createSampleTrip(env, deps);
    const bytes = makeJpegBytes(5);
    const thumbBytes = makeJpegBytes(3);

    for (const mediaId of ['m-del-1', 'm-del-2', 'm-del-3']) {
      await handleRequest(
        new Request(`https://andia.workers.dev/api/shared/media/${mediaId}`, {
          method: 'PUT',
          headers: bearerHeaders(created.shareToken, '203.0.113.63', {
            'Content-Type': 'image/jpeg',
            'Content-Length': String(bytes.byteLength),
            'X-Place-Id': 'place-1',
          }),
          body: bytes,
        }),
        env,
        ctx,
        deps,
      );
      await handleRequest(
        new Request(`https://andia.workers.dev/api/shared/media/${mediaId}/thumb`, {
          method: 'PUT',
          headers: bearerHeaders(created.shareToken, '203.0.113.63', {
            'Content-Type': 'image/jpeg',
            'Content-Length': String(thumbBytes.byteLength),
            'X-Place-Id': 'place-1',
          }),
          body: thumbBytes,
        }),
        env,
        ctx,
        deps,
      );
    }
    assert.equal(objects.size, 6);

    // 1) Explicit DELETE /api/shared/media/:mediaId
    const del1 = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/media/m-del-1', {
        method: 'DELETE',
        headers: bearerHeaders(created.shareToken),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(del1.status, 200);
    const del1Body = (await del1.json()) as { tripMediaBytes: number };
    assert.equal(del1Body.tripMediaBytes, 16);
    assert.equal(objects.size, 4);

    // 2) Tombstone via POST /api/shared/changes
    const del2 = await handleRequest(
      new Request('https://andia.workers.dev/api/shared/changes', {
        method: 'POST',
        headers: bearerHeaders(created.shareToken, '203.0.113.63', {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          changes: [{ kind: 'media', id: 'm-del-2', deleted: true }],
        }),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(del2.status, 200);
    const del2Body = (await del2.json()) as { mediaBytes: number };
    assert.equal(del2Body.mediaBytes, 8);
    assert.equal(objects.size, 2);

    // 3) DELETE /api/shared purges entire R2 prefix and D1 entities/media_objects
    const delTrip = await handleRequest(
      new Request('https://andia.workers.dev/api/shared', {
        method: 'DELETE',
        headers: bearerHeaders(created.ownerToken),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(delTrip.status, 200);
    assert.equal(objects.size, 0);

    const mediaRowCount = raw
      .prepare('SELECT COUNT(*) AS count FROM media_objects WHERE trip_id = ?')
      .get(created.tripId) as { count: number };
    const entityRowCount = raw
      .prepare('SELECT COUNT(*) AS count FROM entities WHERE trip_id = ?')
      .get(created.tripId) as { count: number };
    assert.equal(mediaRowCount.count, 0);
    assert.equal(entityRowCount.count, 0);

    const readAfterDelete = await handleRequest(
      new Request('https://andia.workers.dev/api/shared', {
        headers: bearerHeaders(created.ownerToken),
      }),
      env,
      ctx,
      deps,
    );
    assert.equal(readAfterDelete.status, 404);
  });
});
