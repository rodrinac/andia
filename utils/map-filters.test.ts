/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { PlacePin } from '@/types/trip';

import {
  availableMapCategories,
  buildMapDayOptions,
  defaultSelectedDay,
  filterPlacesForMap,
  regionForFilteredPlaces,
} from './map-filters.ts';
import { NEUTRAL_WORLD_REGION, zoomForRegion } from './map-viewport.ts';

const TODAY = '2027-04-11';

function place(overrides: Partial<PlacePin> & Pick<PlacePin, 'id'>): PlacePin {
  return {
    tripId: 'trip-1',
    title: overrides.id,
    city: 'Rome',
    category: 'attraction',
    date: TODAY,
    sequenceOrder: 0,
    status: 'planned',
    ...overrides,
  };
}

describe('buildMapDayOptions', () => {
  it('lists every trip day in order, marks today, and counts stops per day', () => {
    const options = buildMapDayOptions(
      { startDate: '2027-04-10', endDate: '2027-04-12' },
      [
        place({ id: 'a', date: '2027-04-10' }),
        place({ id: 'b', date: '2027-04-11' }),
        place({ id: 'c', date: '2027-04-11' }),
      ],
      TODAY,
    );

    assert.deepEqual(options, [
      { date: '2027-04-10', dayNumber: 1, isToday: false, stopCount: 1 },
      { date: '2027-04-11', dayNumber: 2, isToday: true, stopCount: 2 },
      { date: '2027-04-12', dayNumber: 3, isToday: false, stopCount: 0 },
    ]);
  });

  it('returns an empty list for missing or invalid date ranges', () => {
    assert.deepEqual(buildMapDayOptions(undefined, [], TODAY), []);
    assert.deepEqual(
      buildMapDayOptions({ startDate: '2027-04-12', endDate: '2027-04-10' }, [], TODAY),
      [],
    );
    assert.deepEqual(
      buildMapDayOptions({ startDate: 'bad', endDate: '2027-04-10' }, [], TODAY),
      [],
    );
  });
});

describe('availableMapCategories', () => {
  it('returns only categories present in the trip in canonical order', () => {
    const categories = availableMapCategories([
      place({ id: 'a', category: 'tip' }),
      place({ id: 'b', category: 'food' }),
      place({ id: 'c', category: 'food' }),
      place({ id: 'd', category: 'attraction' }),
    ]);

    assert.deepEqual(categories, ['attraction', 'food', 'tip']);
  });
});

describe('defaultSelectedDay', () => {
  it('defaults to today during a multi-day trip when today has stops', () => {
    const places = [place({ id: 'day1', date: '2027-04-10' }), place({ id: 'day2', date: TODAY })];
    const options = buildMapDayOptions(
      { startDate: '2027-04-10', endDate: '2027-04-12' },
      places,
      TODAY,
    );

    assert.equal(defaultSelectedDay(options, places), TODAY);
  });

  it('defaults to today during an empty multi-day trip', () => {
    const options = buildMapDayOptions(
      { startDate: '2027-04-10', endDate: '2027-04-12' },
      [],
      TODAY,
    );

    assert.equal(defaultSelectedDay(options, []), TODAY);
  });

  it('returns null when stops exist only on other days so pins stay visible', () => {
    const places = [place({ id: 'day1', date: '2027-04-10' })];
    const options = buildMapDayOptions(
      { startDate: '2027-04-10', endDate: '2027-04-12' },
      places,
      TODAY,
    );

    assert.equal(defaultSelectedDay(options, places), null);
  });

  it('returns null outside the trip dates or on a single-day trip', () => {
    const beforeTrip = buildMapDayOptions(
      { startDate: '2027-04-15', endDate: '2027-04-18' },
      [place({ id: 'a', date: '2027-04-15' })],
      TODAY,
    );
    assert.equal(defaultSelectedDay(beforeTrip, [place({ id: 'a', date: '2027-04-15' })]), null);

    const singleDay = buildMapDayOptions(
      { startDate: TODAY, endDate: TODAY },
      [place({ id: 'a', date: TODAY })],
      TODAY,
    );
    assert.equal(defaultSelectedDay(singleDay, [place({ id: 'a', date: TODAY })]), null);
  });
});

describe('filterPlacesForMap', () => {
  const stops = [
    place({ id: 'd1-attr', date: '2027-04-10', category: 'attraction' }),
    place({ id: 'd1-food', date: '2027-04-10', category: 'food' }),
    place({ id: 'd2-food', date: '2027-04-11', category: 'food' }),
    place({ id: 'd2-transit', date: '2027-04-11', category: 'transit' }),
  ];

  it('returns all stops when no filters are active', () => {
    assert.deepEqual(
      filterPlacesForMap(stops, { day: null, category: null }).map((s) => s.id),
      ['d1-attr', 'd1-food', 'd2-food', 'd2-transit'],
    );
  });

  it('filters by day alone', () => {
    assert.deepEqual(
      filterPlacesForMap(stops, { day: '2027-04-10', category: null }).map((s) => s.id),
      ['d1-attr', 'd1-food'],
    );
  });

  it('filters by category alone', () => {
    assert.deepEqual(
      filterPlacesForMap(stops, { day: null, category: 'food' }).map((s) => s.id),
      ['d1-food', 'd2-food'],
    );
  });

  it('combines day and category filters', () => {
    assert.deepEqual(
      filterPlacesForMap(stops, { day: '2027-04-11', category: 'food' }).map((s) => s.id),
      ['d2-food'],
    );
    assert.deepEqual(filterPlacesForMap(stops, { day: '2027-04-11', category: 'attraction' }), []);
  });
});

describe('regionForFilteredPlaces', () => {
  it('frames every coordinated pin in the filtered set, including skipped stops', () => {
    const region = regionForFilteredPlaces({
      filteredPlaces: [
        place({
          id: 'colosseum',
          coordinates: { latitude: 41.89, longitude: 12.49 },
        }),
        place({
          id: 'pantheon',
          status: 'skipped',
          coordinates: { latitude: 41.91, longitude: 12.47 },
        }),
      ],
      destinations: ['Rome', 'Naples'],
    });

    assert.ok(Math.abs(region.latitude - 41.9) < 0.0001);
    assert.ok(Math.abs(region.longitude - 12.48) < 0.0001);
    assert.ok(zoomForRegion(region) > 12);
  });

  it('falls back to the trip destination region when filtered stops have no coordinates', () => {
    const region = regionForFilteredPlaces({
      filteredPlaces: [place({ id: 'note' })],
      destinations: ['Naples'],
    });

    assert.ok(Math.abs(region.latitude - 40.8518) < 0.001);
    assert.ok(Math.abs(region.longitude - 14.2681) < 0.001);
  });

  it('falls back to fallbackPlaces when destinations are unlocated, or world view when empty', () => {
    const withFallback = regionForFilteredPlaces({
      filteredPlaces: [place({ id: 'note', city: 'Lisbon' })],
      destinations: ['Lisbon'],
      fallbackPlaces: [
        place({
          id: 'belem',
          city: 'Lisbon',
          coordinates: { latitude: 38.6916, longitude: -9.216 },
        }),
      ],
    });
    assert.equal(withFallback.latitude, 38.6916);
    assert.equal(withFallback.longitude, -9.216);

    const world = regionForFilteredPlaces({
      filteredPlaces: [place({ id: 'note', city: 'Lisbon' })],
      destinations: ['Lisbon'],
    });
    assert.deepEqual(world, NEUTRAL_WORLD_REGION);
  });
});
