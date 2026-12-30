import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { SharedTripLinkRecord } from '../store/sharing-state.ts';
import type { TripState } from '../store/trip-state.ts';
import type { MediaItem, PlacePin, Trip } from '../types/trip.ts';
import {
  buildPushBatchFromPending,
  buildRemoteMergeAction,
  computeBackoffMs,
  diffTripStateForSync,
  findUnuploadedSharedPhotos,
  SYNC_BACKOFF_BASE_MS,
  SYNC_BACKOFF_MAX_MS,
} from './sync-engine.ts';

const TRIP_1: Trip = {
  id: 'trip-1',
  title: 'Lisbon',
  startDate: '2026-05-01',
  endDate: '2026-05-03',
  destinations: ['Lisbon'],
};

const PLACE_1: PlacePin = {
  id: 'p-1',
  tripId: 'trip-1',
  title: 'Alfama',
  city: 'Lisbon',
  category: 'attraction',
  date: '2026-05-01',
  sequenceOrder: 0,
  status: 'planned',
};

const PLACE_2: PlacePin = {
  id: 'p-2',
  tripId: 'trip-1',
  title: 'Belem',
  city: 'Lisbon',
  category: 'attraction',
  date: '2026-05-01',
  sequenceOrder: 1,
  status: 'planned',
};

const PHOTO_1: MediaItem = {
  id: 'm-photo',
  placePinId: 'p-1',
  type: 'photo',
  uri: 'idb://media/trip-1/p-1/m-photo.jpg',
  createdAt: '2026-05-01T10:00:00Z',
  sortOrder: 0,
};

const VIDEO_1: MediaItem = {
  id: 'm-video',
  placePinId: 'p-1',
  type: 'video',
  uri: 'idb://media/trip-1/p-1/m-video.mp4',
  createdAt: '2026-05-01T10:05:00Z',
  sortOrder: 1,
};

function makeState(overrides: Partial<TripState> = {}): TripState {
  return {
    trips: [TRIP_1],
    activeTripId: 'trip-1',
    places: [PLACE_1, PLACE_2],
    media: [PHOTO_1, VIDEO_1],
    ...overrides,
  };
}

describe('sync-engine', () => {
  it('computes exponential backoff capped at 5 minutes', () => {
    assert.equal(computeBackoffMs(0), SYNC_BACKOFF_BASE_MS);
    assert.equal(computeBackoffMs(1), SYNC_BACKOFF_BASE_MS);
    assert.equal(computeBackoffMs(2), SYNC_BACKOFF_BASE_MS * 2);
    assert.equal(computeBackoffMs(10), SYNC_BACKOFF_MAX_MS);
  });

  it('ignores unshared trips, non-local actions, and local videos in diffTripStateForSync', () => {
    const prev = makeState();
    const next = makeState({
      trips: [{ ...TRIP_1, title: 'Lisbon Updated' }],
      places: [PLACE_1],
    });

    assert.deepEqual(
      diffTripStateForSync(prev, next, [{ type: 'UPDATE_TRIP', trip: next.trips[0] }], new Set()),
      {},
    );
    assert.deepEqual(
      diffTripStateForSync(
        prev,
        next,
        [
          {
            type: 'APPLY_REMOTE_CHANGES',
            localTripId: 'trip-1',
            placeUpserts: [],
            placeDeleteIds: [],
          },
        ],
        new Set(['trip-1']),
      ),
      {},
    );

    const videoChanged = makeState({
      media: [PHOTO_1, { ...VIDEO_1, caption: 'Local clip' }],
    });
    assert.deepEqual(
      diffTripStateForSync(
        prev,
        videoChanged,
        [{ type: 'UPDATE_MEDIA', media: videoChanged.media[1] }],
        new Set(['trip-1']),
      ),
      {},
    );
  });

  it('captures trip edits, deleted stops, and all stops reordered by MOVE_PLACE', () => {
    const prev = makeState();
    const moved = makeState({
      places: [
        { ...PLACE_1, sequenceOrder: 1 },
        { ...PLACE_2, sequenceOrder: 0 },
      ],
    });
    const moveDiff = diffTripStateForSync(
      prev,
      moved,
      [{ type: 'MOVE_PLACE', id: 'p-2', direction: 'up' }],
      new Set(['trip-1']),
    );
    assert.deepEqual(moveDiff['trip-1'], [
      { kind: 'place', id: 'p-1' },
      { kind: 'place', id: 'p-2' },
    ]);

    const deleted = makeState({ places: [PLACE_1] });
    const delDiff = diffTripStateForSync(
      prev,
      deleted,
      [{ type: 'DELETE_PLACE', id: 'p-2' }],
      new Set(['trip-1']),
    );
    assert.deepEqual(delDiff['trip-1'], [{ kind: 'place', id: 'p-2', deleted: true }]);

    const tripEdited = makeState({ trips: [{ ...TRIP_1, title: 'Lisbon 2026' }] });
    const tripDiff = diffTripStateForSync(
      prev,
      tripEdited,
      [{ type: 'UPDATE_TRIP', trip: tripEdited.trips[0] }],
      new Set(['trip-1']),
    );
    assert.deepEqual(tripDiff['trip-1'], [{ kind: 'trip', id: 'trip-1' }]);
  });

  it('maps local IDs to remoteTripEntityId and emits tombstones when items are gone', () => {
    const record: SharedTripLinkRecord = {
      localTripId: 'trip-1',
      sharedTripId: 'trp_1',
      remoteTripEntityId: 'remote-trip-id',
      role: 'owner',
      shareToken: 'shareToken1234567890CD',
      ownerToken: 'ownerToken1234567890AB',
      lastRev: 1,
      sharedAt: '2026-12-30T00:00:00Z',
    };

    const batch = buildPushBatchFromPending(record, makeState(), [
      { kind: 'trip', id: 'trip-1', localSeq: 1 },
      { kind: 'place', id: 'p-1', localSeq: 2 },
      { kind: 'place', id: 'missing-place', localSeq: 3 },
    ]);

    assert.equal(batch[0]?.id, 'remote-trip-id');
    assert.equal(batch[1]?.data?.tripId, 'remote-trip-id');
    assert.deepEqual(batch[2], { kind: 'place', id: 'missing-place', deleted: true });
  });

  it('skips remote entities that still have pending local edits', () => {
    const action = buildRemoteMergeAction(
      'trip-1',
      'remote-trip-id',
      [
        {
          kind: 'place',
          id: 'p-1',
          rev: 4,
          data: { tripId: 'remote-trip-id', title: 'Stale Remote', date: '2026-05-01' },
          deleted: false,
          updatedBy: 'Ana',
          updatedAt: '2026-12-30T01:00:00Z',
        },
        {
          kind: 'place',
          id: 'p-3',
          rev: 4,
          data: {
            tripId: 'remote-trip-id',
            title: 'LX Factory',
            city: 'Lisbon',
            date: '2026-05-02',
            category: 'food',
            status: 'planned',
            sequenceOrder: 0,
          },
          deleted: false,
          updatedBy: 'Ana',
          updatedAt: '2026-12-30T01:00:00Z',
        },
        {
          kind: 'place',
          id: 'p-2',
          rev: 4,
          data: null,
          deleted: true,
          updatedBy: 'Ana',
          updatedAt: '2026-12-30T01:00:00Z',
        },
      ],
      [{ kind: 'place', id: 'p-1', localSeq: 5 }],
    );

    assert.ok(action);
    assert.deepEqual(
      action.placeUpserts.map((p) => [p.id, p.title, p.tripId, p.updatedBy]),
      [['p-3', 'LX Factory', 'trip-1', 'Ana']],
    );
    assert.deepEqual(action.placeDeleteIds, ['p-2']);
  });

  it('finds unuploaded local photos and holds media metadata push until uploaded', () => {
    const remotePhoto: MediaItem = {
      id: 'm-remote',
      placePinId: 'p-1',
      type: 'photo',
      uri: 'shared-media://trip-1/m-remote',
      createdAt: '2026-05-01T11:00:00Z',
      sortOrder: 2,
    };
    const state = makeState({ media: [PHOTO_1, VIDEO_1, remotePhoto] });
    const record: SharedTripLinkRecord = {
      localTripId: 'trip-1',
      sharedTripId: 'trp_1',
      role: 'owner',
      shareToken: 'shareToken1234567890CD',
      ownerToken: 'ownerToken1234567890AB',
      lastRev: 1,
      sharedAt: '2026-12-30T00:00:00Z',
    };

    assert.deepEqual(
      findUnuploadedSharedPhotos(record, state).map((m) => m.id),
      ['m-photo'],
    );
    assert.deepEqual(
      buildPushBatchFromPending(record, state, [{ kind: 'media', id: 'm-photo', localSeq: 1 }]),
      [],
    );

    const uploadedRecord: SharedTripLinkRecord = { ...record, uploadedMediaIds: ['m-photo'] };
    assert.deepEqual(findUnuploadedSharedPhotos(uploadedRecord, state), []);
    const readyBatch = buildPushBatchFromPending(uploadedRecord, state, [
      { kind: 'media', id: 'm-photo', localSeq: 1 },
    ]);
    assert.equal(readyBatch.length, 1);
    assert.equal(readyBatch[0]?.id, 'm-photo');
  });
});
