/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  pinsFromPlaces,
  regionForDestinations,
  regionLabel,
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

  it('falls back to a Rome and Naples frame for an unknown destination', () => {
    const region = regionForDestinations(['Florence']);
    assert.equal(regionLabel(['Florence']), 'Rome & Naples');
    assert.ok(region.latitude < 41.9028 && region.latitude > 40.8518);
    assert.ok(region.latitudeDelta > 1);
  });
});

describe('zoomForRegion', () => {
  it('zooms in more for a tighter region', () => {
    const city = zoomForRegion(regionForDestinations(['Rome']));
    const both = zoomForRegion(regionForDestinations(['Rome', 'Naples']));
    assert.ok(city > both);
    assert.ok(city <= 16);
    assert.ok(both >= 4);
  });
});

describe('pinsFromPlaces', () => {
  it('keeps saved coordinates and still lists stops that cannot be plotted', () => {
    const pins = pinsFromPlaces(
      [
        place({
          id: 'pantheon',
          title: 'Pantheon',
          coordinates: { latitude: 41.8986, longitude: 12.4769 },
        }),
        place({ id: 'note', title: 'Note', city: 'Somewhere', category: 'tip' }),
      ],
      () => '#8839ef',
    );

    assert.equal(pins[0]?.coordinates?.latitude, 41.8986);
    assert.equal(pins[0]?.approximate, false);
    assert.equal(pins[1]?.coordinates, undefined);
    assert.equal(pins[1]?.title, 'Note');
  });

  it('spreads city-only stops around that city', () => {
    const pins = pinsFromPlaces(
      [
        place({ id: 'one', title: 'One', city: 'Rome' }),
        place({ id: 'two', title: 'Two', city: 'Rome' }),
        place({ id: 'three', title: 'Three', city: 'Naples', startTime: '13:00' }),
      ],
      (category) => (category === 'attraction' ? '#8839ef' : '#000'),
    );

    assert.equal(pins[0]?.approximate, true);
    assert.equal(pins[1]?.approximate, true);
    assert.notEqual(pins[0]?.coordinates?.latitude, pins[1]?.coordinates?.latitude);
    assert.ok(Math.abs((pins[0]?.coordinates?.latitude ?? 0) - 41.9028) < 0.05);
    assert.ok(Math.abs((pins[2]?.coordinates?.latitude ?? 0) - 40.8518) < 0.05);
    assert.equal(pins[2]?.subtitle, '13:00 · Near Naples');
    assert.equal(pins[0]?.color, '#8839ef');
  });
});
