import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { geocodeDestinations, geocodePlace, parseGeocodeResponse } from './geocode.ts';

const reply = (body: unknown, ok = true) =>
  (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

describe('geocode', () => {
  it('reads the first valid hit', () => {
    assert.deepEqual(parseGeocodeResponse([{ lat: 'x' }, { lat: '38.72', lon: '-9.14' }]), {
      latitude: 38.72,
      longitude: -9.14,
    });
    assert.equal(parseGeocodeResponse([]), undefined);
    assert.equal(parseGeocodeResponse({}), undefined);
    assert.equal(parseGeocodeResponse([{ lat: '95', lon: '0' }]), undefined);
  });

  it('returns coordinates for a found place', async () => {
    const found = await geocodePlace('Lisbon', {
      fetchImpl: reply([{ lat: '38.72', lon: '-9.14' }]),
    });
    assert.deepEqual(found, { latitude: 38.72, longitude: -9.14 });
  });

  it('never throws on network or HTTP failure', async () => {
    const boom = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    assert.equal(await geocodePlace('Lisbon', { fetchImpl: boom }), undefined);
    assert.equal(await geocodePlace('Lisbon', { fetchImpl: reply([], false) }), undefined);
    assert.equal(await geocodePlace('a', { fetchImpl: boom }), undefined);
  });

  it('skips destinations that already have a centre', async () => {
    let calls = 0;
    const counting = (async () => {
      calls += 1;
      return { ok: true, json: async () => [{ lat: '1', lon: '2' }] };
    }) as unknown as typeof fetch;
    const centers = await geocodeDestinations(
      ['Lisbon', 'Porto'],
      { Lisbon: { latitude: 38, longitude: -9 } },
      { fetchImpl: counting },
    );
    assert.equal(calls, 1);
    assert.deepEqual(centers.Porto, { latitude: 1, longitude: 2 });
    assert.deepEqual(centers.Lisbon, { latitude: 38, longitude: -9 });
  });
});
