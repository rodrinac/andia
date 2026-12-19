import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  AndiaApiError,
  fetchPlaceTips,
  formatAlbumInstagramCopy,
  formatPlaceTipsForNotes,
  generateAlbumCaptions,
  getAndiaApiBaseUrl,
  isAndiaApiConfigured,
  searchPlaces,
} from './andia-api.ts';

describe('andia-api utilities', () => {
  it('normalizes and checks EXPO_PUBLIC_ANDIA_API_URL', () => {
    assert.equal(getAndiaApiBaseUrl(''), null);
    assert.equal(getAndiaApiBaseUrl('   '), null);
    assert.equal(isAndiaApiConfigured(''), false);
    assert.equal(
      getAndiaApiBaseUrl('https://andia.workers.dev/api///'),
      'https://andia.workers.dev/api',
    );
    assert.equal(isAndiaApiConfigured('https://andia.workers.dev/api'), true);
  });

  it('searches and validates places from /places/search', async () => {
    const results = await searchPlaces('Colosseum', {
      city: 'Rome',
      baseUrl: 'https://andia.workers.dev/api',
      fetchImpl: async (url) => {
        assert.equal(
          String(url),
          'https://andia.workers.dev/api/places/search?q=Colosseum&city=Rome',
        );
        return new Response(
          JSON.stringify({
            results: [
              {
                id: '1',
                name: 'Colosseum',
                subtitle: 'Rome, Italy',
                city: 'Rome',
                coordinates: { latitude: 41.89021, longitude: 12.492231 },
              },
              { id: 'bad', name: 'Missing coords' },
            ],
          }),
          { status: 200 },
        );
      },
    });
    assert.equal(results.length, 1);
    assert.equal(results[0].name, 'Colosseum');
  });

  it('surfaces friendly errors for 429 and 503 responses', async () => {
    await assert.rejects(
      () =>
        fetchPlaceTips(
          { title: 'Pantheon', city: 'Rome', category: 'attraction' },
          {
            baseUrl: 'https://andia.workers.dev/api',
            fetchImpl: async () =>
              new Response(
                JSON.stringify({ error: 'Too many requests', parameters: { retry_after: 45 } }),
                { status: 429, headers: { 'Retry-After': '45' } },
              ),
          },
        ),
      (error: unknown) => {
        assert.ok(error instanceof AndiaApiError);
        assert.equal(error.status, 429);
        assert.equal(error.retryAfter, 45);
        assert.match(error.message, /45s/);
        return true;
      },
    );

    await assert.rejects(
      () =>
        generateAlbumCaptions(
          {
            tripTitle: 'Italy',
            destinations: ['Rome'],
            stops: [{ title: 'Pantheon', city: 'Rome' }],
          },
          {
            baseUrl: 'https://andia.workers.dev/api',
            fetchImpl: async () => new Response(JSON.stringify({ error: 'down' }), { status: 503 }),
          },
        ),
      (error: unknown) => {
        assert.ok(error instanceof AndiaApiError);
        assert.equal(error.status, 503);
        return true;
      },
    );
  });

  it('formats place tips and Instagram album captions cleanly', () => {
    const formattedTips = formatPlaceTipsForNotes({
      summary: 'Stunning viewpoint at sunset.',
      bestTime: '18:00',
      nearbyFood: 'Trattoria down the hill',
      transitTip: 'Bus 115 stops nearby',
      localEtiquette: 'Bring a light jacket',
    });
    assert.match(formattedTips, /Best time: 18:00/);
    assert.match(formattedTips, /Transit: Bus 115 stops nearby/);

    const copy = formatAlbumInstagramCopy({
      albumTitle: 'Rome in Bloom',
      journalBlurb: 'Golden afternoons.',
      instagramCaption: 'Espresso, cobblestones, repeat.',
      hashtags: ['#Rome', '#Italy'],
      slideCaptions: [],
    });
    assert.equal(copy, 'Espresso, cobblestones, repeat.\n\n#Rome #Italy');
  });
});
