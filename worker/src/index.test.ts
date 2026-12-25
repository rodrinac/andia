import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { handleRequest } from './index.ts';
import type { WorkerCache, WorkerDeps, WorkerRuntimeEnv } from './types.ts';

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
    assert.equal(res.headers.get('access-control-allow-methods'), 'GET, POST, OPTIONS');
    assert.equal(res.headers.get('access-control-allow-headers'), 'Content-Type');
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
