/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { PlacePin } from '@/types/trip';

import {
  focusRegionForStop,
  nextStopCardState,
  recenterTarget,
  regionForPoints,
} from './map-camera.ts';
import { NEUTRAL_WORLD_REGION, zoomForRegion } from './map-viewport.ts';

const TODAY = '2027-04-10';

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

describe('focusRegionForStop', () => {
  it('returns a close-up region for a stop with valid coordinates', () => {
    const region = focusRegionForStop(
      place({
        id: 'colosseum',
        coordinates: { latitude: 41.89021, longitude: 12.492231 },
      }),
    );

    assert.ok(region);
    assert.equal(region.latitude, 41.89021);
    assert.equal(region.longitude, 12.492231);
    assert.ok(region.latitudeDelta <= 0.025);
  });

  it('returns null when the stop has no coordinates or invalid coordinates', () => {
    assert.equal(focusRegionForStop(null), null);
    assert.equal(focusRegionForStop(place({ id: 'unpinned' })), null);
    assert.equal(
      focusRegionForStop(place({ id: 'bad', coordinates: { latitude: 95, longitude: 12 } })),
      null,
    );
  });
});

describe('regionForPoints', () => {
  it('returns null when no valid coordinates are given', () => {
    assert.equal(regionForPoints([]), null);
    assert.equal(regionForPoints([undefined, { latitude: Number.NaN, longitude: 12 }]), null);
  });

  it('frames a single point with a minimum street-level delta', () => {
    const region = regionForPoints([{ latitude: 41.89021, longitude: 12.492231 }]);
    assert.ok(region);
    assert.equal(region.latitude, 41.89021);
    assert.equal(region.longitude, 12.492231);
    assert.equal(region.latitudeDelta, 0.02);
    assert.equal(region.longitudeDelta, 0.02);
  });

  it('frames multiple points around their midpoint with padding', () => {
    const region = regionForPoints([
      { latitude: 41.89, longitude: 12.48 },
      { latitude: 41.91, longitude: 12.5 },
    ]);

    assert.ok(region);
    assert.ok(Math.abs(region.latitude - 41.9) < 0.0001);
    assert.ok(Math.abs(region.longitude - 12.49) < 0.0001);
    assert.ok(region.latitudeDelta > 0.02);
    assert.ok(region.longitudeDelta > 0.02);
  });

  it('zooms out further for wider spans than for nearby stops', () => {
    const romeRoute = regionForPoints([
      { latitude: 41.89021, longitude: 12.492231 },
      { latitude: 41.898611, longitude: 12.476872 },
    ]);
    const italyRoute = regionForPoints([
      { latitude: 41.89021, longitude: 12.492231 },
      { latitude: 40.8518, longitude: 14.2681 },
    ]);

    assert.ok(romeRoute && italyRoute);
    assert.ok(zoomForRegion(romeRoute) > zoomForRegion(italyRoute));
  });
});

describe('recenterTarget', () => {
  it('fits the active day route when stops on the next stop day have coordinates', () => {
    const colosseum = place({
      id: 'colosseum',
      date: TODAY,
      coordinates: { latitude: 41.89, longitude: 12.49 },
    });
    const pantheon = place({
      id: 'pantheon',
      date: TODAY,
      coordinates: { latitude: 41.9, longitude: 12.47 },
    });
    const naples = place({
      id: 'naples',
      date: '2027-04-12',
      city: 'Naples',
      coordinates: { latitude: 40.8518, longitude: 14.2681 },
    });

    const target = recenterTarget({
      places: [colosseum, pantheon, naples],
      destinations: ['Rome', 'Naples'],
      nextStop: colosseum,
      today: TODAY,
    });

    assert.equal(target.scope, 'day');
    assert.equal(target.accessibilityLabel, 'Recenter map on day route');
    assert.ok(Math.abs(target.region.latitude - 41.895) < 0.0001);
    assert.ok(Math.abs(target.region.longitude - 12.48) < 0.0001);
  });

  it('excludes skipped stops from the day route when active stops exist on that day', () => {
    const planned = place({
      id: 'planned',
      date: TODAY,
      coordinates: { latitude: 41.89, longitude: 12.49 },
    });
    const skippedFar = place({
      id: 'skipped-far',
      date: TODAY,
      status: 'skipped',
      coordinates: { latitude: 40.85, longitude: 14.26 },
    });

    const target = recenterTarget({
      places: [planned, skippedFar],
      destinations: ['Rome'],
      nextStop: planned,
      today: TODAY,
    });

    assert.equal(target.scope, 'day');
    assert.equal(target.region.latitude, 41.89);
    assert.equal(target.region.longitude, 12.49);
  });

  it('falls back to all trip stops when the active day has no coordinated stops', () => {
    const unpinnedToday = place({ id: 'note', date: TODAY });
    const tomorrowPinned = place({
      id: 'naples',
      date: '2027-04-11',
      city: 'Naples',
      coordinates: { latitude: 40.8518, longitude: 14.2681 },
    });

    const target = recenterTarget({
      places: [unpinnedToday, tomorrowPinned],
      destinations: ['Rome', 'Naples'],
      nextStop: unpinnedToday,
      today: TODAY,
    });

    assert.equal(target.scope, 'trip');
    assert.equal(target.accessibilityLabel, 'Recenter map on trip stops');
    assert.equal(target.region.latitude, 40.8518);
    assert.equal(target.region.longitude, 14.2681);
  });

  it('falls back to the destination region when no stops have coordinates', () => {
    const target = recenterTarget({
      places: [place({ id: 'unpinned' })],
      destinations: ['Naples'],
      nextStop: place({ id: 'unpinned' }),
      today: TODAY,
    });

    assert.equal(target.scope, 'destination');
    assert.equal(target.accessibilityLabel, 'Recenter map');
    assert.ok(Math.abs(target.region.latitude - 40.8518) < 0.001);
    assert.ok(Math.abs(target.region.longitude - 14.2681) < 0.001);
  });

  it('falls back to the neutral world region for an unlocated destination with no coordinated stops', () => {
    const target = recenterTarget({
      places: [place({ id: 'unpinned', city: 'Lisbon' })],
      destinations: ['Lisbon'],
      nextStop: place({ id: 'unpinned', city: 'Lisbon' }),
      today: TODAY,
    });

    assert.equal(target.scope, 'destination');
    assert.equal(target.accessibilityLabel, 'Recenter map');
    assert.deepEqual(target.region, NEUTRAL_WORLD_REGION);
  });
});

describe('nextStopCardState', () => {
  it('returns empty when the trip has no stops', () => {
    assert.deepEqual(nextStopCardState([], TODAY), { kind: 'empty' });
  });

  it('returns next with canCenter true when the next stop has coordinates', () => {
    const colosseum = place({
      id: 'colosseum',
      startTime: '09:00',
      coordinates: { latitude: 41.89021, longitude: 12.492231 },
    });

    const state = nextStopCardState([colosseum], TODAY);
    assert.equal(state.kind, 'next');
    assert.equal(state.place.id, 'colosseum');
    assert.equal(state.canCenter, true);
    assert.equal(state.focusRegion?.latitude, 41.89021);
  });

  it('returns next with canCenter false when the next stop has no coordinates', () => {
    const note = place({ id: 'packing', startTime: '08:00' });

    const state = nextStopCardState([note], TODAY);
    assert.equal(state.kind, 'next');
    assert.equal(state.place.id, 'packing');
    assert.equal(state.canCenter, false);
    assert.equal(state.focusRegion, null);
  });

  it('returns all-done with counts when every stop is visited or skipped', () => {
    const state = nextStopCardState(
      [
        place({ id: 'a', status: 'visited' }),
        place({ id: 'b', status: 'visited' }),
        place({ id: 'c', status: 'skipped' }),
      ],
      TODAY,
    );

    assert.deepEqual(state, {
      kind: 'all-done',
      visitedCount: 2,
      skippedCount: 1,
      summary: '2 visited · 1 skipped',
    });
  });

  it('returns none-upcoming when only past planned stops remain', () => {
    const state = nextStopCardState([place({ id: 'past', date: '2027-04-09' })], TODAY);
    assert.deepEqual(state, { kind: 'none-upcoming' });
  });
});
