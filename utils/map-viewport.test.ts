/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  NEUTRAL_WORLD_REGION,
  pinsFromPlaces,
  regionForDestinations,
  regionForPlace,
  regionLabel,
  resolveDestinationsViewport,
  zoomForRegion,
  type MappablePlace,
} from './map-viewport.ts';

function place(overrides: Partial<MappablePlace> & Pick<MappablePlace, 'id'>): MappablePlace {
  return {
    title: overrides.id,
    city: 'Rome',
    category: 'attraction',
    ...overrides,
  };
}

describe('regionForDestinations', () => {
  it('centers a Rome trip on Rome', () => {
    const region = regionForDestinations(['Rome']);
    assert.ok(Math.abs(region.latitude - 41.9028) < 0.001);
    assert.ok(Math.abs(region.longitude - 12.4964) < 0.001);
    assert.equal(regionLabel(['Rome']), 'Rome');
    assert.equal(regionLabel(['roma']), 'Rome');
  });

  it('centers a Naples trip on Naples', () => {
    const region = regionForDestinations(['Napoli']);
    assert.ok(Math.abs(region.latitude - 40.8518) < 0.001);
    assert.ok(Math.abs(region.longitude - 14.2681) < 0.001);
    assert.equal(regionLabel(['Nápoles']), 'Naples');
  });

  it('frames both cities when the trip includes Rome and Naples', () => {
    const region = regionForDestinations(['Naples', 'Rome']);
    assert.ok(region.latitude < 41.9028 && region.latitude > 40.8518);
    assert.ok(region.longitude > 12.4964 && region.longitude < 14.2681);
    assert.ok(region.latitudeDelta > 1);
    assert.ok(region.longitudeDelta > 1);
    assert.equal(regionLabel(['Rome and Naples']), 'Rome & Naples');
  });

  it('frames a looked-up destination outside Italy', () => {
    const centers = { Lisbon: { latitude: 38.7223, longitude: -9.1393 } };
    const region = regionForDestinations(['Lisbon'], centers);
    assert.equal(region.latitude, 38.7223);
    assert.equal(region.longitudeDelta, 0.09);
    assert.equal(regionLabel(['Lisbon', 'Porto', 'Faro']), 'Lisbon & 2 more');
  });

  it('frames both cities when a single destination string includes Rome and Naples', () => {
    const resolved = resolveDestinationsViewport(['Rome and Naples']);
    assert.equal(resolved.hasLocation, true);
    assert.ok(resolved.region.latitude < 41.9028 && resolved.region.latitude > 40.8518);
    assert.ok(resolved.region.longitude > 12.4964 && resolved.region.longitude < 14.2681);
    assert.ok(resolved.region.latitudeDelta > 1);
    assert.ok(resolved.region.longitudeDelta > 1);
  });

  it('uses a neutral label when destinations are empty or blank', () => {
    assert.equal(regionLabel([]), 'Your trip');
    assert.equal(regionLabel(['   ']), 'Your trip');
  });

  it('returns the neutral world region when an unknown destination has no lookup or stops', () => {
    const resolved = resolveDestinationsViewport(['Florence']);
    assert.equal(regionLabel(['Florence']), 'Florence');
    assert.equal(resolved.hasLocation, false);
    assert.deepEqual(resolved.region, NEUTRAL_WORLD_REGION);
    assert.deepEqual(regionForDestinations(['Florence']), NEUTRAL_WORLD_REGION);
  });

  it('falls back to a single coordinated stop when no destination has a coordinate', () => {
    const stop = { latitude: 38.6916, longitude: -9.216 };
    const resolved = resolveDestinationsViewport(['Lisbon'], undefined, [stop]);
    assert.equal(resolved.hasLocation, true);
    assert.equal(resolved.region.latitude, 38.6916);
    assert.equal(resolved.region.longitude, -9.216);
    assert.ok(resolved.region.latitudeDelta < 0.05);
  });

  it('frames multiple coordinated stops when no destination has a coordinate', () => {
    const stop1 = { latitude: 38.6916, longitude: -9.216 };
    const stop2 = { latitude: 38.7139, longitude: -9.1394 };
    const resolved = resolveDestinationsViewport(['Lisbon'], undefined, [stop1, stop2]);
    assert.equal(resolved.hasLocation, true);
    assert.ok(resolved.region.latitude > 38.6916 && resolved.region.latitude < 38.7139);
    assert.ok(resolved.region.longitude > -9.216 && resolved.region.longitude < -9.1394);
  });
});

describe('zoomForRegion', () => {
  it('zooms in more for a tighter region and supports world zoom', () => {
    const city = zoomForRegion(regionForDestinations(['Rome']));
    const both = zoomForRegion(regionForDestinations(['Rome', 'Naples']));
    const world = zoomForRegion(NEUTRAL_WORLD_REGION);
    assert.ok(city > both);
    assert.ok(city <= 16);
    assert.equal(world, 2);
    assert.ok(world < both);
  });
});

describe('regionForPlace', () => {
  it('frames a saved coordinate up close', () => {
    const region = regionForPlace('Rome', { latitude: 41.89021, longitude: 12.492231 });
    assert.equal(region.latitude, 41.89021);
    assert.equal(region.longitude, 12.492231);
    assert.ok(region.latitudeDelta < 0.05);
  });

  it('frames the city when the stop has no coordinate', () => {
    const region = regionForPlace('Naples');
    assert.ok(Math.abs(region.latitude - 40.8518) < 0.001);
    assert.ok(Math.abs(region.longitude - 14.2681) < 0.001);
  });

  it('ignores a coordinate outside the valid range', () => {
    const region = regionForPlace('Rome', { latitude: 120, longitude: 12 });
    assert.ok(Math.abs(region.latitude - 41.9028) < 0.001);
  });

  it('centers an unknown city from saved destination centers or falls back to world view', () => {
    const centers = { Lisbon: { latitude: 38.7223, longitude: -9.1393 } };
    const lisbon = regionForPlace('Lisbon', undefined, centers);
    assert.equal(lisbon.latitude, 38.7223);
    assert.equal(lisbon.longitude, -9.1393);
    assert.deepEqual(regionForPlace('UnknownCity'), NEUTRAL_WORLD_REGION);
  });
});

describe('pinsFromPlaces', () => {
  it('plots saved coordinates and still lists stops that have none', () => {
    const pins = pinsFromPlaces(
      [
        place({
          id: 'pantheon',
          title: 'Pantheon',
          coordinates: { latitude: 41.8986, longitude: 12.4769 },
        }),
        place({ id: 'forum', title: 'Forum', city: 'Rome' }),
        place({ id: 'note', title: 'Note', city: 'Somewhere', category: 'tip' }),
        place({ id: 'bad', title: 'Bad', coordinates: { latitude: 120, longitude: 12 } }),
      ],
      () => ({ color: '#8839ef', icon: 'star' }),
    );

    assert.equal(pins[0]?.coordinates?.latitude, 41.8986);
    assert.equal(pins[0]?.coordinates?.longitude, 12.4769);
    assert.equal(pins[1]?.coordinates, undefined);
    assert.equal(pins[1]?.title, 'Forum');
    assert.equal(pins[2]?.coordinates, undefined);
    assert.equal(pins[2]?.title, 'Note');
    assert.equal(pins[3]?.coordinates, undefined);
  });

  it('builds a subtitle from the time and city', () => {
    const pins = pinsFromPlaces(
      [place({ id: 'three', title: 'Three', city: 'Naples', startTime: '13:00' })],
      (category) =>
        category === 'attraction'
          ? { color: '#8839ef', icon: 'star' }
          : { color: '#000000', icon: 'place' },
    );

    assert.equal(pins[0]?.subtitle, '13:00 · Naples');
    assert.equal(pins[0]?.coordinates, undefined);
    assert.equal(pins[0]?.color, '#8839ef');
    assert.equal(pins[0]?.icon, 'star');
    assert.equal(pins[0]?.status, 'planned');
  });

  it('keeps visit status and falls back when the category icon is blank', () => {
    const pins = pinsFromPlaces(
      [place({ id: 'ate', category: 'food', status: 'visited' })],
      () => ({ color: '#fe640b', icon: '' }),
    );

    assert.equal(pins[0]?.status, 'visited');
    assert.equal(pins[0]?.color, '#fe640b');
    assert.equal(pins[0]?.icon, 'place');
  });
});
