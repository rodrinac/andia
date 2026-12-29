/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { MediaItem, PlacePin, Trip } from '@/types/trip';

import { buildTripAlbum, buildTripHighlights, formatAlbumDayDate } from './album.ts';

function makeTrip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: 'trip-1',
    title: 'Rome',
    startDate: '2027-04-10',
    endDate: '2027-04-12',
    destinations: ['Rome'],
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
    uri: `file:///${overrides.id}.jpg`,
    createdAt: '2027-04-10T10:00:00Z',
    sortOrder: 0,
    ...overrides,
  };
}

describe('formatAlbumDayDate', () => {
  it('formats valid ISO dates in UTC without timezone drift', () => {
    assert.equal(formatAlbumDayDate('2027-04-10'), 'Saturday, Apr 10');
    assert.equal(formatAlbumDayDate('2027-04-12'), 'Monday, Apr 12');
  });

  it('returns invalid strings unchanged', () => {
    assert.equal(formatAlbumDayDate('not-a-date'), 'not-a-date');
  });
});

describe('buildTripAlbum', () => {
  it('returns an empty album when trip is missing, invalid, or has no media', () => {
    assert.deepEqual(buildTripAlbum(undefined, [], []), {
      days: [],
      totalMedia: 0,
      totalPlacesWithMedia: 0,
    });

    assert.deepEqual(
      buildTripAlbum(makeTrip({ startDate: '2027-04-15', endDate: '2027-04-10' }), [], []),
      { days: [], totalMedia: 0, totalPlacesWithMedia: 0 },
    );

    const stopWithoutMedia = makePlace({ id: 'stop-1' });
    assert.deepEqual(buildTripAlbum(makeTrip(), [stopWithoutMedia], []), {
      days: [],
      totalMedia: 0,
      totalPlacesWithMedia: 0,
    });
  });

  it('groups media by day and stop in timeline and sortOrder sequence', () => {
    const trip = makeTrip({ startDate: '2027-04-10', endDate: '2027-04-12' });
    const places = [
      // Day 1: morning (09:00) should precede afternoon (15:00) even if created later.
      makePlace({ id: 'p-afternoon', date: '2027-04-10', startTime: '15:00', sequenceOrder: 0 }),
      makePlace({ id: 'p-morning', date: '2027-04-10', startTime: '09:00', sequenceOrder: 1 }),
      makePlace({ id: 'p-no-media', date: '2027-04-10', startTime: '12:00', sequenceOrder: 2 }),
      // Day 2 has no media-bearing stops at all -> omitted, Day 3 still keeps dayNumber 3.
      makePlace({ id: 'p-day2-empty', date: '2027-04-11', sequenceOrder: 0 }),
      // Day 3: untimed stops follow sequenceOrder.
      makePlace({ id: 'p-day3-b', date: '2027-04-12', sequenceOrder: 1 }),
      makePlace({ id: 'p-day3-a', date: '2027-04-12', sequenceOrder: 0 }),
    ];
    const media = [
      makeMedia({ id: 'm-2', placePinId: 'p-morning', sortOrder: 1, caption: 'Second' }),
      makeMedia({ id: 'm-1', placePinId: 'p-morning', sortOrder: 0, caption: 'First' }),
      makeMedia({ id: 'm-3', placePinId: 'p-afternoon', sortOrder: 0 }),
      makeMedia({ id: 'm-4', placePinId: 'p-day3-a', sortOrder: 0 }),
      makeMedia({ id: 'm-5', placePinId: 'p-day3-b', sortOrder: 0 }),
    ];

    const album = buildTripAlbum(trip, places, media);

    assert.equal(album.totalMedia, 5);
    assert.equal(album.totalPlacesWithMedia, 4);
    assert.deepEqual(
      album.days.map((day) => ({
        date: day.date,
        dayNumber: day.dayNumber,
        mediaCount: day.mediaCount,
        places: day.places.map((p) => ({
          id: p.place.id,
          mediaIds: p.media.map((m) => m.id),
        })),
      })),
      [
        {
          date: '2027-04-10',
          dayNumber: 1,
          mediaCount: 3,
          places: [
            { id: 'p-morning', mediaIds: ['m-1', 'm-2'] },
            { id: 'p-afternoon', mediaIds: ['m-3'] },
          ],
        },
        {
          date: '2027-04-12',
          dayNumber: 3,
          mediaCount: 2,
          places: [
            { id: 'p-day3-a', mediaIds: ['m-4'] },
            { id: 'p-day3-b', mediaIds: ['m-5'] },
          ],
        },
      ],
    );
  });

  it('keeps each trip album isolated to its own stops and media', () => {
    const rome = makeTrip({ id: 'trip-rome', title: 'Rome' });
    const kyoto = makeTrip({ id: 'trip-kyoto', title: 'Kyoto' });

    const places = [
      makePlace({ id: 'rome-stop', tripId: 'trip-rome', date: '2027-04-10' }),
      makePlace({ id: 'kyoto-stop', tripId: 'trip-kyoto', date: '2027-04-10' }),
    ];
    const media = [
      makeMedia({ id: 'rome-photo', placePinId: 'rome-stop', sortOrder: 0 }),
      makeMedia({ id: 'kyoto-photo', placePinId: 'kyoto-stop', sortOrder: 0 }),
    ];

    const romeAlbum = buildTripAlbum(rome, places, media);
    assert.equal(romeAlbum.totalMedia, 1);
    assert.deepEqual(
      romeAlbum.days[0]?.places.map((p) => p.place.id),
      ['rome-stop'],
    );

    const kyotoAlbum = buildTripAlbum(kyoto, places, media);
    assert.equal(kyotoAlbum.totalMedia, 1);
    assert.deepEqual(
      kyotoAlbum.days[0]?.places.map((p) => p.place.id),
      ['kyoto-stop'],
    );
  });
});

describe('buildTripHighlights', () => {
  it('returns only highlighted media ordered by storyOrder then timeline fallback, isolated per trip', () => {
    const rome = makeTrip({ id: 'trip-rome', startDate: '2027-04-10', endDate: '2027-04-12' });
    const kyoto = makeTrip({ id: 'trip-kyoto', startDate: '2027-05-01', endDate: '2027-05-01' });

    const places = [
      makePlace({ id: 'r-day1', tripId: 'trip-rome', date: '2027-04-10', startTime: '09:00' }),
      makePlace({ id: 'r-day3', tripId: 'trip-rome', date: '2027-04-12', startTime: '11:00' }),
      makePlace({ id: 'k-day1', tripId: 'trip-kyoto', date: '2027-05-01', startTime: '08:00' }),
    ];

    const media = [
      makeMedia({
        id: 'r-1',
        placePinId: 'r-day1',
        sortOrder: 0,
        isHighlight: true,
        storyOrder: 1,
      }),
      makeMedia({ id: 'r-2', placePinId: 'r-day1', sortOrder: 1 }), // not highlighted
      makeMedia({
        id: 'r-3',
        placePinId: 'r-day3',
        sortOrder: 0,
        isHighlight: true,
        storyOrder: 0,
      }),
      makeMedia({ id: 'r-4', placePinId: 'r-day1', sortOrder: 2, isHighlight: true }), // no storyOrder yet -> after explicit
      makeMedia({
        id: 'k-1',
        placePinId: 'k-day1',
        sortOrder: 0,
        isHighlight: true,
        storyOrder: 0,
      }),
    ];

    const romeHighlights = buildTripHighlights(rome, places, media);
    assert.deepEqual(
      romeHighlights.map((entry) => ({
        id: entry.media.id,
        placeId: entry.place.id,
        dayNumber: entry.dayNumber,
      })),
      [
        { id: 'r-3', placeId: 'r-day3', dayNumber: 3 },
        { id: 'r-1', placeId: 'r-day1', dayNumber: 1 },
        { id: 'r-4', placeId: 'r-day1', dayNumber: 1 },
      ],
    );

    const kyotoHighlights = buildTripHighlights(kyoto, places, media);
    assert.deepEqual(
      kyotoHighlights.map((entry) => entry.media.id),
      ['k-1'],
    );

    assert.deepEqual(buildTripHighlights(undefined, places, media), []);
  });

  it('keeps unavailable media in the album while excluding it from highlights', () => {
    const trip = makeTrip({ id: 'trip-rome', startDate: '2027-04-10', endDate: '2027-04-10' });
    const places = [makePlace({ id: 'p-1', tripId: 'trip-rome', date: '2027-04-10' })];
    const media = [
      makeMedia({
        id: 'm-dead',
        placePinId: 'p-1',
        sortOrder: 0,
        isHighlight: true,
        storyOrder: 0,
        unavailable: true,
      }),
      makeMedia({
        id: 'm-live',
        placePinId: 'p-1',
        sortOrder: 1,
        isHighlight: true,
        storyOrder: 1,
      }),
    ];

    const album = buildTripAlbum(trip, places, media);
    assert.equal(album.totalMedia, 2);
    assert.deepEqual(
      buildTripHighlights(trip, places, media).map((entry) => entry.media.id),
      ['m-live'],
    );
  });
});
