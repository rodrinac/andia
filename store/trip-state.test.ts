/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { MediaItem, PlacePin, Trip } from '@/types/trip';

import {
  canAddMediaToPlace,
  CURRENT_SCHEMA_VERSION,
  getMediaForPlace,
  getTripHighlightMedia,
  initialState,
  MAX_MEDIA_PER_PLACE,
  normalizeLoadedState,
  serializeTripState,
  tripReducer,
  type TripState,
} from './trip-state.ts';

function makeTrip(overrides: Partial<Trip> & Pick<Trip, 'id'>): Trip {
  return {
    title: 'Italy in April',
    emoji: '🇮🇹',
    startDate: '2027-04-10',
    endDate: '2027-04-14',
    destinations: ['Rome', 'Naples'],
    ...overrides,
  };
}

function makePlace(overrides: Partial<PlacePin> & Pick<PlacePin, 'id'>): PlacePin {
  return {
    tripId: 'trip-1',
    title: overrides.id,
    city: 'Rome',
    category: 'attraction',
    date: '2027-04-10',
    sequenceOrder: 0,
    status: 'planned',
    ...overrides,
  };
}

function makeMedia(
  overrides: Partial<MediaItem> & Pick<MediaItem, 'id' | 'placePinId'>,
): MediaItem {
  return {
    type: 'photo',
    uri: `file:///media/${overrides.id}.jpg`,
    createdAt: '2027-04-10T10:00:00.000Z',
    sortOrder: 0,
    ...overrides,
  };
}

function baseState(): TripState {
  return {
    trips: [makeTrip({ id: 'trip-1' }), makeTrip({ id: 'trip-2', title: 'Lisbon' })],
    activeTripId: 'trip-1',
    places: [
      makePlace({ id: 'place-1', tripId: 'trip-1', title: 'Colosseum' }),
      makePlace({ id: 'place-2', tripId: 'trip-1', title: 'Pantheon', sequenceOrder: 1 }),
      makePlace({ id: 'place-3', tripId: 'trip-2', title: 'Alfama', city: 'Lisbon' }),
    ],
    media: [],
  };
}

describe('media actions in tripReducer', () => {
  it('adds up to 4 media items per place with contiguous sortOrder and blocks a 5th', () => {
    let state = baseState();

    for (let i = 1; i <= MAX_MEDIA_PER_PLACE; i++) {
      assert.equal(canAddMediaToPlace(state.media, 'place-1'), true);
      state = tripReducer(state, {
        type: 'ADD_MEDIA',
        media: makeMedia({
          id: `m-${i}`,
          placePinId: 'place-1',
          type: i === 4 ? 'video' : 'photo',
          sortOrder: 0,
        }),
      });
    }

    assert.equal(canAddMediaToPlace(state.media, 'place-1'), false);
    assert.deepEqual(
      getMediaForPlace(state.media, 'place-1').map((item) => [item.id, item.sortOrder]),
      [
        ['m-1', 0],
        ['m-2', 1],
        ['m-3', 2],
        ['m-4', 3],
      ],
    );

    const afterFifth = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-5', placePinId: 'place-1' }),
    });
    assert.equal(afterFifth, state);
    assert.equal(getMediaForPlace(afterFifth.media, 'place-1').length, MAX_MEDIA_PER_PLACE);

    // Another place still has its own 4-item budget.
    assert.equal(canAddMediaToPlace(state.media, 'place-2'), true);
    const withOtherPlace = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-other', placePinId: 'place-2' }),
    });
    assert.equal(getMediaForPlace(withOtherPlace.media, 'place-2').length, 1);
  });

  it('ignores ADD_MEDIA for missing places, duplicate ids, or empty uri', () => {
    const start = tripReducer(baseState(), {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-1', placePinId: 'place-1' }),
    });

    assert.equal(
      tripReducer(start, {
        type: 'ADD_MEDIA',
        media: makeMedia({ id: 'm-dup', placePinId: 'missing-place' }),
      }),
      start,
    );
    assert.equal(
      tripReducer(start, {
        type: 'ADD_MEDIA',
        media: makeMedia({ id: 'm-1', placePinId: 'place-2' }),
      }),
      start,
    );
    assert.equal(
      tripReducer(start, {
        type: 'ADD_MEDIA',
        media: makeMedia({ id: 'm-empty', placePinId: 'place-1', uri: '' }),
      }),
      start,
    );
  });

  it('updates caption and metadata without changing sortOrder or resurrecting deleted items', () => {
    let state = baseState();
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-1', placePinId: 'place-1' }),
    });
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-2', placePinId: 'place-1' }),
    });

    const target = state.media.find((item) => item.id === 'm-2')!;
    const updated = tripReducer(state, {
      type: 'UPDATE_MEDIA',
      media: { ...target, caption: 'Golden hour at the arch', uri: 'file:///local/m-2.jpg' },
    });

    const saved = updated.media.find((item) => item.id === 'm-2')!;
    assert.equal(saved.caption, 'Golden hour at the arch');
    assert.equal(saved.uri, 'file:///local/m-2.jpg');
    assert.equal(saved.sortOrder, 1);

    const missingUpdate = tripReducer(updated, {
      type: 'UPDATE_MEDIA',
      media: makeMedia({ id: 'm-missing', placePinId: 'place-1', caption: 'Ghost' }),
    });
    assert.equal(missingUpdate, updated);
  });

  it('enforces the 4-item limit when UPDATE_MEDIA moves media to another place', () => {
    let state = baseState();
    for (let i = 1; i <= MAX_MEDIA_PER_PLACE; i++) {
      state = tripReducer(state, {
        type: 'ADD_MEDIA',
        media: makeMedia({ id: `p1-${i}`, placePinId: 'place-1' }),
      });
    }
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'p2-1', placePinId: 'place-2' }),
    });

    const mover = state.media.find((item) => item.id === 'p2-1')!;
    const blocked = tripReducer(state, {
      type: 'UPDATE_MEDIA',
      media: { ...mover, placePinId: 'place-1' },
    });
    assert.equal(blocked, state);

    const moved = tripReducer(state, {
      type: 'UPDATE_MEDIA',
      media: { ...mover, placePinId: 'place-3' },
    });
    assert.equal(getMediaForPlace(moved.media, 'place-2').length, 0);
    assert.deepEqual(
      getMediaForPlace(moved.media, 'place-3').map((item) => [item.id, item.sortOrder]),
      [['p2-1', 0]],
    );
  });

  it('removes media, renumbers remaining items for that place, and frees the slot', () => {
    let state = baseState();
    for (let i = 1; i <= MAX_MEDIA_PER_PLACE; i++) {
      state = tripReducer(state, {
        type: 'ADD_MEDIA',
        media: makeMedia({ id: `m-${i}`, placePinId: 'place-1' }),
      });
    }
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'other-1', placePinId: 'place-2' }),
    });
    const otherRef = state.media.find((item) => item.id === 'other-1');

    const removed = tripReducer(state, { type: 'REMOVE_MEDIA', id: 'm-2' });
    assert.deepEqual(
      getMediaForPlace(removed.media, 'place-1').map((item) => [item.id, item.sortOrder]),
      [
        ['m-1', 0],
        ['m-3', 1],
        ['m-4', 2],
      ],
    );
    assert.equal(
      removed.media.find((item) => item.id === 'other-1'),
      otherRef,
    );
    assert.equal(canAddMediaToPlace(removed.media, 'place-1'), true);

    const refilled = tripReducer(removed, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-5', placePinId: 'place-1' }),
    });
    assert.deepEqual(
      getMediaForPlace(refilled.media, 'place-1').map((item) => [item.id, item.sortOrder]),
      [
        ['m-1', 0],
        ['m-3', 1],
        ['m-4', 2],
        ['m-5', 3],
      ],
    );

    assert.equal(tripReducer(refilled, { type: 'REMOVE_MEDIA', id: 'nope' }), refilled);
  });

  it('reorders media within a place without dropping omitted items or touching other places', () => {
    let state = baseState();
    for (const id of ['m-1', 'm-2', 'm-3']) {
      state = tripReducer(state, {
        type: 'ADD_MEDIA',
        media: makeMedia({ id, placePinId: 'place-1' }),
      });
    }
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'p2-1', placePinId: 'place-2' }),
    });
    const p2Ref = state.media.find((item) => item.id === 'p2-1');

    const reordered = tripReducer(state, {
      type: 'REORDER_MEDIA',
      placePinId: 'place-1',
      orderedIds: ['m-3', 'm-1', 'm-2'],
    });
    assert.deepEqual(
      getMediaForPlace(reordered.media, 'place-1').map((item) => [item.id, item.sortOrder]),
      [
        ['m-3', 0],
        ['m-1', 1],
        ['m-2', 2],
      ],
    );
    assert.equal(
      reordered.media.find((item) => item.id === 'p2-1'),
      p2Ref,
    );

    // Partial list + foreign/duplicate ids still keeps all items of place-1 in deterministic order.
    const partial = tripReducer(reordered, {
      type: 'REORDER_MEDIA',
      placePinId: 'place-1',
      orderedIds: ['p2-1', 'm-2', 'm-2', 'unknown'],
    });
    assert.deepEqual(
      getMediaForPlace(partial.media, 'place-1').map((item) => [item.id, item.sortOrder]),
      [
        ['m-2', 0],
        ['m-3', 1],
        ['m-1', 2],
      ],
    );

    // Same order is a no-op.
    assert.equal(
      tripReducer(partial, {
        type: 'REORDER_MEDIA',
        placePinId: 'place-1',
        orderedIds: ['m-2', 'm-3', 'm-1'],
      }),
      partial,
    );
  });

  it('toggles highlights and reorders story sequence per trip without altering itinerary or gallery order', () => {
    let state = baseState();
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-1', placePinId: 'place-1' }),
    });
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-2', placePinId: 'place-1' }),
    });
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-3', placePinId: 'place-2' }),
    });
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 't2-1', placePinId: 'place-3' }),
    });

    // Toggle highlights on trip-1 (m-2, then m-3) and trip-2 (t2-1).
    state = tripReducer(state, { type: 'TOGGLE_MEDIA_HIGHLIGHT', id: 'm-2' });
    state = tripReducer(state, { type: 'TOGGLE_MEDIA_HIGHLIGHT', id: 'm-3' });
    state = tripReducer(state, { type: 'TOGGLE_MEDIA_HIGHLIGHT', id: 't2-1' });

    assert.deepEqual(
      getTripHighlightMedia(state.media, state.places, 'trip-1').map((item) => [
        item.id,
        item.storyOrder,
      ]),
      [
        ['m-2', 0],
        ['m-3', 1],
      ],
    );
    assert.deepEqual(
      getTripHighlightMedia(state.media, state.places, 'trip-2').map((item) => [
        item.id,
        item.storyOrder,
      ]),
      [['t2-1', 0]],
    );

    const placesBefore = state.places;
    const place1GalleryBefore = getMediaForPlace(state.media, 'place-1').map((item) => item.id);

    // Reorder trip-1 story (m-3 before m-2) without changing trip-2 or itinerary/gallery order.
    state = tripReducer(state, {
      type: 'REORDER_STORY',
      tripId: 'trip-1',
      orderedIds: ['m-3', 't2-1', 'm-2', 'm-1'],
    });
    assert.deepEqual(
      getTripHighlightMedia(state.media, state.places, 'trip-1').map((item) => [
        item.id,
        item.storyOrder,
      ]),
      [
        ['m-3', 0],
        ['m-2', 1],
      ],
    );
    assert.equal(state.places, placesBefore);
    assert.deepEqual(
      getMediaForPlace(state.media, 'place-1').map((item) => item.id),
      place1GalleryBefore,
    );
    assert.deepEqual(
      getTripHighlightMedia(state.media, state.places, 'trip-2').map((item) => [
        item.id,
        item.storyOrder,
      ]),
      [['t2-1', 0]],
    );

    // Unhighlighting m-3 compacts m-2 to storyOrder 0.
    state = tripReducer(state, { type: 'TOGGLE_MEDIA_HIGHLIGHT', id: 'm-3' });
    assert.deepEqual(
      getTripHighlightMedia(state.media, state.places, 'trip-1').map((item) => [
        item.id,
        item.storyOrder,
      ]),
      [['m-2', 0]],
    );
    const unmarked = state.media.find((item) => item.id === 'm-3');
    assert.equal(unmarked?.isHighlight, undefined);
    assert.equal(unmarked?.storyOrder, undefined);

    // Round-trip persistence keeps highlight state and story order intact.
    const reloaded = normalizeLoadedState(JSON.parse(JSON.stringify(serializeTripState(state))));
    assert.deepEqual(reloaded, state);
  });
});

describe('cascading media cleanup', () => {
  it('DELETE_PLACE removes linked media while keeping media on other places', () => {
    let state = baseState();
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-1', placePinId: 'place-1' }),
    });
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-2', placePinId: 'place-1' }),
    });
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-keep', placePinId: 'place-2' }),
    });

    const next = tripReducer(state, { type: 'DELETE_PLACE', id: 'place-1' });
    assert.deepEqual(
      next.places.map((p) => p.id),
      ['place-2', 'place-3'],
    );
    assert.deepEqual(
      next.media.map((m) => m.id),
      ['m-keep'],
    );
  });

  it('DELETE_TRIP removes the trip, its places, and all linked media', () => {
    let state = baseState();
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-t1-a', placePinId: 'place-1' }),
    });
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-t1-b', placePinId: 'place-2' }),
    });
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-t2', placePinId: 'place-3' }),
    });

    const next = tripReducer(state, { type: 'DELETE_TRIP', id: 'trip-1' });
    assert.deepEqual(
      next.trips.map((t) => t.id),
      ['trip-2'],
    );
    assert.equal(next.activeTripId, 'trip-2');
    assert.deepEqual(
      next.places.map((p) => p.id),
      ['place-3'],
    );
    assert.deepEqual(
      next.media.map((m) => m.id),
      ['m-t2'],
    );

    const empty = tripReducer(next, { type: 'DELETE_TRIP', id: 'trip-2' });
    assert.deepEqual(empty, initialState);
  });

  it('CLEAR_ALL_DATA resets trips, places, and media', () => {
    const state = tripReducer(baseState(), {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-1', placePinId: 'place-1' }),
    });
    assert.deepEqual(tripReducer(state, { type: 'CLEAR_ALL_DATA' }), initialState);
  });
});

describe('schema versioning and migration', () => {
  it('serializes state with CURRENT_SCHEMA_VERSION and round-trips without loss', () => {
    let state = baseState();
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-1', placePinId: 'place-1', caption: 'Morning light' }),
    });
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-2', placePinId: 'place-1', type: 'video' }),
    });

    const persisted = serializeTripState(state);
    assert.equal(persisted.schemaVersion, CURRENT_SCHEMA_VERSION);

    const reloaded = normalizeLoadedState(JSON.parse(JSON.stringify(persisted)));
    assert.deepEqual(reloaded, state);
  });

  it('migrates legacy v0 { trip, places } without losing any trip or stop fields', () => {
    const place = makePlace({
      id: 'place-1',
      tripId: 'trip-legacy',
      coordinates: { latitude: 41.8902, longitude: 12.4922 },
      startTime: '09:30',
      notes: 'Book underground access',
      tips: 'Arrive 20 min early',
      reservationInfo: 'REF-123',
      status: 'visited',
    });

    const v0 = {
      trip: {
        id: 'trip-legacy',
        title: '🇮🇹 Italy in April',
        emoji: '🇮🇹',
        startDate: '2027-04-10',
        endDate: '2027-04-14',
        destinations: ['Rome', 'Naples'],
      },
      places: [place],
    };

    const migrated = normalizeLoadedState(v0);
    assert.deepEqual(migrated, {
      trips: [
        {
          id: 'trip-legacy',
          title: 'Italy in April',
          emoji: '🇮🇹',
          startDate: '2027-04-10',
          endDate: '2027-04-14',
          destinations: ['Rome', 'Naples'],
        },
      ],
      activeTripId: 'trip-legacy',
      places: [place],
      media: [],
    });
  });

  it('migrates unversioned v1 { trips, activeTripId, places } without data loss', () => {
    const trip1 = makeTrip({ id: 'trip-1', title: 'Rome & Naples' });
    const trip2 = makeTrip({
      id: 'trip-2',
      title: 'Lisbon',
      emoji: '🇵🇹',
      destinations: ['Lisbon'],
    });
    const place1 = makePlace({
      id: 'place-1',
      tripId: 'trip-1',
      coordinates: { latitude: 41.8986, longitude: 12.4769 },
      notes: 'Free entry',
    });
    const place2 = makePlace({ id: 'place-2', tripId: 'trip-2', city: 'Lisbon' });

    const v1 = {
      trips: [trip1, trip2],
      activeTripId: 'trip-2',
      places: [place1, place2],
    };

    const migrated = normalizeLoadedState(v1);
    assert.deepEqual(migrated, {
      trips: [trip1, trip2],
      activeTripId: 'trip-2',
      places: [place1, place2],
      media: [],
    });

    const upgraded = serializeTripState(migrated!);
    assert.equal(upgraded.schemaVersion, CURRENT_SCHEMA_VERSION);
    assert.deepEqual(upgraded.media, []);
  });

  it('sanitizes malformed, duplicate, and over-cap media while preserving valid data', () => {
    const raw = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      trips: [makeTrip({ id: 'trip-1' })],
      activeTripId: 'trip-1',
      places: [makePlace({ id: 'place-1', tripId: 'trip-1' })],
      media: [
        makeMedia({ id: 'm-3', placePinId: 'place-1', sortOrder: 10 }),
        makeMedia({ id: 'm-1', placePinId: 'place-1', sortOrder: 1 }),
        makeMedia({ id: 'm-1', placePinId: 'place-1', sortOrder: 2 }), // duplicate id
        { id: 'bad', placePinId: 'place-1', type: 'audio', uri: 'x', createdAt: '', sortOrder: 0 },
        makeMedia({ id: 'm-2', placePinId: 'place-1', sortOrder: 5 }),
        makeMedia({ id: 'm-4', placePinId: 'place-1', sortOrder: 20 }),
        makeMedia({ id: 'm-5', placePinId: 'place-1', sortOrder: 30 }), // over 4-item cap
      ],
    };

    const loaded = normalizeLoadedState(raw);
    assert.ok(loaded);
    assert.deepEqual(
      loaded.media.map((item) => [item.id, item.sortOrder]),
      [
        ['m-1', 0],
        ['m-2', 1],
        ['m-3', 2],
        ['m-4', 3],
      ],
    );
  });

  it('migrates v2 absolute native container URIs to relative media paths while preserving other URIs', () => {
    const raw = {
      schemaVersion: 2,
      trips: [makeTrip({ id: 'trip-1' })],
      activeTripId: 'trip-1',
      places: [makePlace({ id: 'place-1', tripId: 'trip-1' })],
      media: [
        makeMedia({
          id: 'm-ios',
          placePinId: 'place-1',
          uri: 'file:///var/mobile/Containers/Data/Application/OLD-UUID/Documents/media/trip-1/place-1/m-ios.jpg',
          sortOrder: 0,
        }),
        makeMedia({
          id: 'm-android',
          placePinId: 'place-1',
          uri: 'file:///data/user/0/com.rodrinac.andia/files/media/trip-1/place-1/m-android.png',
          sortOrder: 1,
        }),
        makeMedia({
          id: 'm-idb',
          placePinId: 'place-1',
          uri: 'idb://media/trip-1/place-1/m-idb.webp',
          sortOrder: 2,
        }),
        makeMedia({
          id: 'm-ext',
          placePinId: 'place-1',
          uri: 'file:///colosseum.jpg',
          sortOrder: 3,
        }),
      ],
    };

    const loaded = normalizeLoadedState(raw);
    assert.ok(loaded);
    assert.deepEqual(
      loaded.media.map((item) => [item.id, item.uri]),
      [
        ['m-ios', 'media/trip-1/place-1/m-ios.jpg'],
        ['m-android', 'media/trip-1/place-1/m-android.png'],
        ['m-idb', 'idb://media/trip-1/place-1/m-idb.webp'],
        ['m-ext', 'file:///colosseum.jpg'],
      ],
    );
    assert.equal(serializeTripState(loaded).schemaVersion, 4);
  });

  it('marks persisted blob: URIs unavailable, strips highlights, and prevents re-highlighting until replaced', () => {
    const raw = {
      schemaVersion: 2,
      trips: [makeTrip({ id: 'trip-1' })],
      activeTripId: 'trip-1',
      places: [makePlace({ id: 'place-1', tripId: 'trip-1' })],
      media: [
        makeMedia({
          id: 'm-blob',
          placePinId: 'place-1',
          uri: 'blob:https://andia.expo.app/expired-1',
          sortOrder: 0,
          isHighlight: true,
          storyOrder: 0,
        }),
        makeMedia({
          id: 'm-ok',
          placePinId: 'place-1',
          uri: 'idb://media/trip-1/place-1/m-ok.png',
          sortOrder: 1,
          isHighlight: true,
          storyOrder: 1,
        }),
      ],
    };

    const loaded = normalizeLoadedState(raw);
    assert.ok(loaded);
    assert.deepEqual(loaded.media[0], {
      id: 'm-blob',
      placePinId: 'place-1',
      type: 'photo',
      uri: 'blob:https://andia.expo.app/expired-1',
      createdAt: loaded.media[0].createdAt,
      sortOrder: 0,
      unavailable: true,
    });
    assert.equal(loaded.media[1].unavailable, undefined);
    assert.deepEqual(
      getTripHighlightMedia(loaded.media, loaded.places, 'trip-1').map((item) => item.id),
      ['m-ok'],
    );

    const toggled = tripReducer(loaded, { type: 'TOGGLE_MEDIA_HIGHLIGHT', id: 'm-blob' });
    assert.equal(toggled, loaded);

    const replaced = tripReducer(loaded, {
      type: 'UPDATE_MEDIA',
      media: {
        ...loaded.media[0],
        uri: 'idb://media/trip-1/place-1/m-blob-new.png',
        unavailable: undefined,
      },
    });
    assert.equal(replaced.media.find((item) => item.id === 'm-blob')?.unavailable, undefined);
    assert.equal(
      replaced.media.find((item) => item.id === 'm-blob')?.uri,
      'idb://media/trip-1/place-1/m-blob-new.png',
    );
  });

  it('rejects invalid schemaVersion or corrupted storage payloads', () => {
    assert.equal(normalizeLoadedState(null), null);
    assert.equal(normalizeLoadedState('corrupt'), null);
    assert.equal(
      normalizeLoadedState({ schemaVersion: '2', trips: [], activeTripId: null, places: [] }),
      null,
    );
    assert.equal(
      normalizeLoadedState({ schemaVersion: -1, trips: [], activeTripId: null, places: [] }),
      null,
    );
    assert.equal(normalizeLoadedState({ schemaVersion: 2, trips: [], activeTripId: null }), null);
  });
});

describe('IMPORT_SHARED_TRIP', () => {
  it('appends a new shared trip with its stops and activates it without touching existing trips', () => {
    const state = baseState();
    const sharedTrip: Trip = {
      id: 'shared-1',
      title: 'Kyoto',
      startDate: '2027-04-01',
      endDate: '2027-04-03',
      destinations: ['Kyoto'],
    };
    const sharedPlace: PlacePin = {
      id: 'sp-1',
      tripId: 'shared-1',
      title: 'Fushimi Inari',
      city: 'Kyoto',
      category: 'attraction',
      date: '2027-04-01',
      sequenceOrder: 0,
      status: 'planned',
    };

    const next = tripReducer(state, {
      type: 'IMPORT_SHARED_TRIP',
      trip: sharedTrip,
      places: [sharedPlace],
    });
    assert.equal(next.activeTripId, 'shared-1');
    assert.equal(next.trips.length, 3);
    assert.ok(next.places.some((p) => p.id === 'sp-1'));
  });

  it('replaces an existing trip with the same ID without duplicating and preserves kept media', () => {
    let state = baseState();
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'keep-m', placePinId: 'place-1' }),
    });
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'drop-m', placePinId: 'place-2' }),
    });

    const updatedTrip = { ...state.trips[0], title: 'Rome Updated' };
    const updatedPlace = { ...state.places[0], title: 'Colosseum Updated' };
    const next = tripReducer(state, {
      type: 'IMPORT_SHARED_TRIP',
      trip: updatedTrip,
      places: [updatedPlace],
    });

    assert.equal(next.trips.length, 2);
    assert.equal(next.trips.find((t) => t.id === 'trip-1')?.title, 'Rome Updated');
    assert.equal(next.activeTripId, 'trip-1');
    assert.deepEqual(
      next.media.map((m) => m.id),
      ['keep-m'],
    );
  });
});

describe('schema v4 migration and APPLY_REMOTE_CHANGES', () => {
  it('migrates schemaVersion 3 to 4 preserving valid updatedAt/updatedBy and stripping invalid values', () => {
    const raw = {
      schemaVersion: 3,
      trips: [
        {
          ...makeTrip({ id: 'trip-1' }),
          updatedAt: '2026-12-30T01:00:00Z',
          updatedBy: 'Drigo',
        },
      ],
      activeTripId: 'trip-1',
      places: [
        {
          ...makePlace({ id: 'place-1', tripId: 'trip-1' }),
          updatedAt: 12345,
          updatedBy: '   ',
        },
      ],
      media: [
        {
          ...makeMedia({ id: 'm-1', placePinId: 'place-1' }),
          updatedAt: '2026-12-30T01:05:00Z',
          updatedBy: 'Ana',
        },
      ],
    };

    const loaded = normalizeLoadedState(raw);
    assert.ok(loaded);
    assert.equal(serializeTripState(loaded).schemaVersion, 4);
    assert.equal(loaded.trips[0]?.updatedAt, '2026-12-30T01:00:00Z');
    assert.equal(loaded.trips[0]?.updatedBy, 'Drigo');
    assert.equal(loaded.places[0]?.updatedAt, undefined);
    assert.equal(loaded.places[0]?.updatedBy, undefined);
    assert.equal(loaded.media[0]?.updatedAt, '2026-12-30T01:05:00Z');
    assert.equal(loaded.media[0]?.updatedBy, 'Ana');
  });

  it('applies remote trip updates, stop upserts/deletes, and media tombstones without affecting other trips', () => {
    let state = baseState();
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-1', placePinId: 'place-1' }),
    });
    state = tripReducer(state, {
      type: 'ADD_MEDIA',
      media: makeMedia({ id: 'm-2', placePinId: 'place-2' }),
    });

    const next = tripReducer(state, {
      type: 'APPLY_REMOTE_CHANGES',
      localTripId: 'trip-1',
      tripUpdate: { ...state.trips[0], title: 'Rome Remote', updatedBy: 'Ana' },
      placeUpserts: [
        {
          id: 'place-remote',
          tripId: 'trip-1',
          title: 'Trevi Fountain',
          city: 'Rome',
          category: 'attraction',
          date: '2027-04-10',
          sequenceOrder: 2,
          status: 'planned',
          updatedBy: 'Ana',
        },
      ],
      placeDeleteIds: ['place-1'],
      mediaMetaUpdates: [{ id: 'm-2', updatedBy: 'Ana', updatedAt: '2026-12-30T02:00:00Z' }],
    });

    assert.equal(next.trips.find((t) => t.id === 'trip-1')?.title, 'Rome Remote');
    assert.equal(
      next.places.some((p) => p.id === 'place-1'),
      false,
    );
    assert.equal(
      next.places.some((p) => p.id === 'place-remote'),
      true,
    );
    assert.equal(
      next.places.some((p) => p.id === 'place-3'),
      true,
    );
    assert.deepEqual(
      next.media.map((m) => [m.id, m.updatedBy]),
      [['m-2', 'Ana']],
    );
  });

  it('supports CACHE_SHARED_MEDIA, REMOVE_REJECTED_MEDIA, and merging remote mediaUpserts without losing local URIs', () => {
    let state = baseState();
    state = tripReducer(state, {
      type: 'APPLY_REMOTE_CHANGES',
      localTripId: 'trip-1',
      placeUpserts: [],
      placeDeleteIds: [],
      mediaUpserts: [
        makeMedia({
          id: 'm-remote',
          placePinId: 'place-1',
          uri: 'shared-media://trip-1/m-remote',
          sortOrder: 0,
          updatedBy: 'Ana',
        }),
      ],
    });
    assert.equal(state.media.length, 1);
    assert.equal(state.media[0]?.uri, 'shared-media://trip-1/m-remote');

    state = tripReducer(state, {
      type: 'CACHE_SHARED_MEDIA',
      id: 'm-remote',
      thumbUri: 'idb://media/trip-1/place-1/m-remote_thumb.jpg',
      uri: 'idb://media/trip-1/place-1/m-remote.jpg',
    });
    assert.equal(state.media[0]?.thumbUri, 'idb://media/trip-1/place-1/m-remote_thumb.jpg');
    assert.equal(state.media[0]?.uri, 'idb://media/trip-1/place-1/m-remote.jpg');

    // Subsequent remote metadata update preserves cached local URIs.
    state = tripReducer(state, {
      type: 'APPLY_REMOTE_CHANGES',
      localTripId: 'trip-1',
      placeUpserts: [],
      placeDeleteIds: [],
      mediaUpserts: [
        makeMedia({
          id: 'm-remote',
          placePinId: 'place-1',
          uri: 'shared-media://trip-1/m-remote',
          caption: 'Sunset over Alfama',
          sortOrder: 0,
          updatedBy: 'Ana',
        }),
      ],
    });
    assert.equal(state.media[0]?.uri, 'idb://media/trip-1/place-1/m-remote.jpg');
    assert.equal(state.media[0]?.thumbUri, 'idb://media/trip-1/place-1/m-remote_thumb.jpg');
    assert.equal(state.media[0]?.caption, 'Sunset over Alfama');

    state = tripReducer(state, { type: 'REMOVE_REJECTED_MEDIA', id: 'm-remote' });
    assert.equal(state.media.length, 0);
  });
});
