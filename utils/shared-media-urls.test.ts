import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { SIGNED_URL_RENEWAL_BUFFER_MS, SignedMediaUrlCache } from './shared-media-urls.ts';

describe('SignedMediaUrlCache', () => {
  it('caches fresh URLs, deduplicates in-flight requests, and renews 60s before expiry', async () => {
    let nowMs = Date.UTC(2026, 11, 30, 4, 0, 0);
    let calls = 0;

    const cache = new SignedMediaUrlCache({ now: () => nowMs });
    const fetchUrls = async (_token: string, mediaIds: string[]) => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 10));
      return {
        expiresAt: new Date(nowMs + 10 * 60_000).toISOString(),
        urls: Object.fromEntries(
          mediaIds.map((id) => [
            id,
            {
              originalUrl: `https://andia.workers.dev/m/trips/t/${id}.jpg?exp=1&sig=s${calls}`,
              thumbUrl: `https://andia.workers.dev/m/trips/t/${id}_thumb.jpg?exp=1&sig=t${calls}`,
            },
          ]),
        ),
      };
    };

    const [first, concurrent] = await Promise.all([
      cache.resolve('trp_1', 'm1', 'tok', fetchUrls),
      cache.resolve('trp_1', 'm1', 'tok', fetchUrls),
    ]);
    assert.equal(calls, 1);
    assert.deepEqual(first, concurrent);

    // Still fresh 8 minutes later.
    nowMs += 8 * 60_000;
    const cached = await cache.resolve('trp_1', 'm1', 'tok', fetchUrls);
    assert.equal(calls, 1);
    assert.equal(cached?.thumbUrl, first?.thumbUrl);

    // Within 60s of expiry -> triggers renewal.
    nowMs += 2 * 60_000 - SIGNED_URL_RENEWAL_BUFFER_MS;
    const renewed = await cache.resolve('trp_1', 'm1', 'tok', fetchUrls);
    assert.equal(calls, 2);
    assert.notEqual(renewed?.originalUrl, first?.originalUrl);

    // Explicit invalidation forces another fetch.
    cache.invalidate('trp_1', 'm1');
    await cache.resolve('trp_1', 'm1', 'tok', fetchUrls);
    assert.equal(calls, 3);
  });
});
