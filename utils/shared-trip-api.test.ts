import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { MediaItem, PlacePin, Trip } from '../types/trip.ts';
import { AndiaApiError } from './andia-api.ts';
import {
  buildInitialSharedEntities,
  createSharedTrip,
  deleteSharedTrip,
  fetchSharedTripChanges,
  fetchSharedTripSnapshot,
  isValidShareToken,
  parseSharedTripPreview,
  pushSharedTripChanges,
  rotateSharedTripLink,
} from './shared-trip-api.ts';

const SAMPLE_TRIP: Trip = {
  id: 'trip-1',
  title: 'Lisbon',
  emoji: '🇵🇹',
  startDate: '2026-05-01',
  endDate: '2026-05-03',
  destinations: ['Lisbon'],
};

const SAMPLE_PLACES: PlacePin[] = [
  {
    id: 'place-1',
    tripId: 'trip-1',
    title: 'Alfama',
    city: 'Lisbon',
    category: 'attraction',
    date: '2026-05-01',
    sequenceOrder: 0,
    status: 'planned',
  },
  {
    id: 'place-other',
    tripId: 'trip-2',
    title: 'Other Trip Stop',
    city: 'Porto',
    category: 'food',
    date: '2026-05-02',
    sequenceOrder: 0,
    status: 'planned',
  },
];

const SAMPLE_MEDIA: MediaItem[] = [
  {
    id: 'm1',
    placePinId: 'place-1',
    type: 'photo',
    uri: 'idb://media/trip-1/m1.jpg',
    createdAt: '2026-05-01T10:00:00Z',
    sortOrder: 0,
    caption: 'Morning light',
  },
  {
    id: 'm2',
    placePinId: 'place-1',
    type: 'video',
    uri: 'idb://media/trip-1/m2.mp4',
    createdAt: '2026-05-01T10:05:00Z',
    sortOrder: 1,
  },
  {
    id: 'm3',
    placePinId: 'place-1',
    type: 'photo',
    uri: 'blob:http://localhost/expired',
    createdAt: '2026-05-01T10:10:00Z',
    sortOrder: 2,
    unavailable: true,
  },
  {
    id: 'm4',
    placePinId: 'place-1',
    type: 'photo',
    uri: 'file:///local/m4.jpg',
    createdAt: '2026-05-01T10:15:00Z',
    sortOrder: 3,
  },
];

describe('shared-trip-api', () => {
  it('validates share tokens cleanly', () => {
    assert.equal(isValidShareToken('shareToken1234567890CD'), true);
    assert.equal(isValidShareToken('short'), false);
    assert.equal(isValidShareToken('invalid/slash/token12345'), false);
  });

  it('serializes only trip, matching stops, and available photo metadata without local URIs', () => {
    const entities = buildInitialSharedEntities(SAMPLE_TRIP, SAMPLE_PLACES, SAMPLE_MEDIA);
    assert.deepEqual(
      entities.map((entry) => [entry.kind, entry.id]),
      [
        ['trip', 'trip-1'],
        ['place', 'place-1'],
        ['media', 'm1'],
        ['media', 'm4'],
      ],
    );

    const serialized = JSON.stringify(entities);
    assert.ok(!serialized.includes('idb://'));
    assert.ok(!serialized.includes('blob:'));
    assert.ok(!serialized.includes('file://'));
    assert.ok(!serialized.includes('ownerToken'));
    assert.ok(!serialized.includes('shareToken'));

    const mediaEntity = entities.find((entry) => entry.kind === 'media');
    assert.equal(mediaEntity?.data.placeId, 'place-1');
  });

  it('parses valid shared snapshots and returns null when trip entity is missing', () => {
    const preview = parseSharedTripPreview({
      tripId: 'trp_1',
      role: 'editor',
      rev: 3,
      mediaBytes: 1234,
      mediaQuotaBytes: 200 * 1024 * 1024,
      hasActiveShareLink: true,
      entities: [
        {
          kind: 'trip',
          id: 'trip-1',
          rev: 1,
          data: {
            title: 'Lisbon',
            emoji: '🇵🇹',
            startDate: '2026-05-01',
            endDate: '2026-05-03',
            destinations: ['Lisbon'],
          },
          deleted: false,
          updatedBy: 'Drigo',
          updatedAt: '2026-12-29T00:00:00Z',
        },
        {
          kind: 'place',
          id: 'place-1',
          rev: 2,
          data: {
            title: 'Alfama',
            city: 'Lisbon',
            date: '2026-05-01',
            category: 'attraction',
            status: 'planned',
            sequenceOrder: 0,
          },
          deleted: false,
          updatedBy: 'Drigo',
          updatedAt: '2026-12-29T00:00:00Z',
        },
        {
          kind: 'media',
          id: 'm1',
          rev: 3,
          data: { placeId: 'place-1', type: 'photo' },
          deleted: false,
          updatedBy: 'Ana',
          updatedAt: '2026-12-29T00:00:00Z',
        },
        {
          kind: 'media',
          id: 'm-deleted',
          rev: 3,
          data: null,
          deleted: true,
          updatedBy: 'Ana',
          updatedAt: '2026-12-29T00:00:00Z',
        },
      ],
    });

    assert.ok(preview);
    assert.equal(preview.trip.title, 'Lisbon');
    assert.equal(preview.stopCount, 1);
    assert.equal(preview.photoCount, 1);

    const missing = parseSharedTripPreview({
      tripId: 'trp_1',
      role: 'editor',
      rev: 1,
      mediaBytes: 0,
      mediaQuotaBytes: 100,
      hasActiveShareLink: false,
      entities: [],
    });
    assert.equal(missing, null);
  });

  it('sends bearer tokens strictly in Authorization header and surfaces 404 errors', async () => {
    const shareToken = 'shareToken1234567890CD';
    const ownerToken = 'ownerToken1234567890AB';

    const created = await createSharedTrip(
      { trip: SAMPLE_TRIP, places: SAMPLE_PLACES, media: SAMPLE_MEDIA, author: 'Drigo' },
      {
        baseUrl: 'https://andia.workers.dev/api',
        fetchImpl: async (url, init) => {
          assert.equal(String(url), 'https://andia.workers.dev/api/shared');
          assert.equal(init?.method, 'POST');
          return new Response(JSON.stringify({ tripId: 'trp_1', shareToken, ownerToken, rev: 1 }), {
            status: 201,
          });
        },
      },
    );
    assert.equal(created.tripId, 'trp_1');

    const snapshot = await fetchSharedTripSnapshot(shareToken, {
      baseUrl: 'https://andia.workers.dev/api',
      fetchImpl: async (url, init) => {
        assert.equal(String(url), 'https://andia.workers.dev/api/shared');
        const headers = new Headers(init?.headers);
        assert.equal(headers.get('Authorization'), `Bearer ${shareToken}`);
        return new Response(
          JSON.stringify({
            tripId: 'trp_1',
            role: 'editor',
            rev: 1,
            mediaBytes: 0,
            mediaQuotaBytes: 1000,
            hasActiveShareLink: true,
            entities: [],
          }),
          { status: 200 },
        );
      },
    });
    assert.equal(snapshot.role, 'editor');

    const rotated = await rotateSharedTripLink(ownerToken, {
      baseUrl: 'https://andia.workers.dev/api',
      fetchImpl: async (url, init) => {
        assert.equal(String(url), 'https://andia.workers.dev/api/shared/links/rotate');
        const headers = new Headers(init?.headers);
        assert.equal(headers.get('Authorization'), `Bearer ${ownerToken}`);
        return new Response(
          JSON.stringify({ tripId: 'trp_1', shareToken: 'rotatedToken1234567890' }),
          { status: 200 },
        );
      },
    });
    assert.equal(rotated.shareToken, 'rotatedToken1234567890');

    const deleted = await deleteSharedTrip(ownerToken, {
      baseUrl: 'https://andia.workers.dev/api',
      fetchImpl: async (url, init) => {
        assert.equal(String(url), 'https://andia.workers.dev/api/shared');
        assert.equal(init?.method, 'DELETE');
        const headers = new Headers(init?.headers);
        assert.equal(headers.get('Authorization'), `Bearer ${ownerToken}`);
        return new Response(JSON.stringify({ tripId: 'trp_1', deleted: true }), { status: 200 });
      },
    });
    assert.equal(deleted.deleted, true);

    await assert.rejects(
      () =>
        fetchSharedTripSnapshot(shareToken, {
          baseUrl: 'https://andia.workers.dev/api',
          fetchImpl: async () =>
            new Response(JSON.stringify({ error: 'Shared trip not found.' }), { status: 404 }),
        }),
      (error: unknown) => error instanceof AndiaApiError && error.status === 404,
    );
  });

  it('fetches and pushes revisioned changes with Bearer auth', async () => {
    const shareToken = 'shareToken1234567890CD';

    const pushed = await pushSharedTripChanges(
      shareToken,
      {
        author: 'Ana',
        changes: [{ kind: 'place', id: 'place-1', data: { title: 'Updated' } }],
      },
      {
        baseUrl: 'https://andia.workers.dev/api',
        fetchImpl: async (url, init) => {
          assert.equal(String(url), 'https://andia.workers.dev/api/shared/changes');
          assert.equal(init?.method, 'POST');
          assert.equal(new Headers(init?.headers).get('Authorization'), `Bearer ${shareToken}`);
          return new Response(
            JSON.stringify({ tripId: 'trp_1', rev: 2, mediaBytes: 0, entities: [] }),
            { status: 200 },
          );
        },
      },
    );
    assert.equal(pushed.rev, 2);

    const pulled = await fetchSharedTripChanges(
      shareToken,
      { since: 2, limit: 50 },
      {
        baseUrl: 'https://andia.workers.dev/api',
        fetchImpl: async (url, init) => {
          assert.equal(
            String(url),
            'https://andia.workers.dev/api/shared/changes?since=2&limit=50',
          );
          assert.equal(init?.method, 'GET');
          assert.equal(new Headers(init?.headers).get('Authorization'), `Bearer ${shareToken}`);
          return new Response(
            JSON.stringify({
              tripId: 'trp_1',
              rev: 3,
              since: 2,
              nextSince: 3,
              hasMore: false,
              mediaBytes: 0,
              changes: [],
            }),
            { status: 200 },
          );
        },
      },
    );
    assert.equal(pulled.nextSince, 3);
    assert.equal(pulled.hasMore, false);
  });
});
