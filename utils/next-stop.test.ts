/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { PlacePin } from '@/types/trip';

import { compareStops, findNextStop } from './next-stop.ts';

const TODAY = '2027-04-10';

function place(overrides: Partial<PlacePin> & Pick<PlacePin, 'id' | 'date'>): PlacePin {
  return {
    tripId: 'trip-1',
    title: overrides.id,
    city: 'Rome',
    category: 'attraction',
    sequenceOrder: 0,
    status: 'planned',
    ...overrides,
  };
}

describe('compareStops', () => {
  it('orders by date, then time, then sequence', () => {
    const laterDay = place({ id: 'later-day', date: '2027-04-11', startTime: '08:00' });
    const afternoon = place({
      id: 'afternoon',
      date: TODAY,
      startTime: '15:00',
      sequenceOrder: 0,
    });
    const morning = place({
      id: 'morning',
      date: TODAY,
      startTime: '09:00',
      sequenceOrder: 5,
    });
    const sameTimeEarlier = place({
      id: 'same-early',
      date: TODAY,
      startTime: '15:00',
      sequenceOrder: 1,
    });
    const sameTimeLater = place({
      id: 'same-late',
      date: TODAY,
      startTime: '15:00',
      sequenceOrder: 2,
    });

    const ordered = [laterDay, sameTimeLater, afternoon, morning, sameTimeEarlier].sort(
      compareStops,
    );

    assert.deepEqual(
      ordered.map((stop) => stop.id),
      ['morning', 'afternoon', 'same-early', 'same-late', 'later-day'],
    );
  });

  it('keeps an untimed stop in its sequence slot instead of inventing a time', () => {
    const timedLaterSequence = place({
      id: 'timed',
      date: TODAY,
      startTime: '09:00',
      sequenceOrder: 2,
    });
    const untimedEarlierSequence = place({ id: 'untimed', date: TODAY, sequenceOrder: 0 });

    assert.ok(compareStops(untimedEarlierSequence, timedLaterSequence) < 0);
  });
});

describe('findNextStop', () => {
  it('returns null when nothing is still planned from today on', () => {
    const places = [
      place({ id: 'past', date: '2027-04-09' }),
      place({ id: 'done', date: TODAY, status: 'visited' }),
      place({ id: 'noped', date: '2027-04-11', status: 'skipped' }),
    ];

    assert.equal(findNextStop(places, TODAY), null);
    assert.equal(findNextStop([], TODAY), null);
  });

  it('picks the earliest planned stop from today, ignoring earlier days', () => {
    const past = place({ id: 'past', date: '2027-04-09', startTime: '08:00', sequenceOrder: 0 });
    const afternoon = place({ id: 'afternoon', date: TODAY, startTime: '15:00', sequenceOrder: 0 });
    const morning = place({ id: 'morning', date: TODAY, startTime: '09:00', sequenceOrder: 4 });
    const tomorrow = place({ id: 'tomorrow', date: '2027-04-11', startTime: '08:00' });

    assert.equal(findNextStop([past, afternoon, tomorrow, morning], TODAY)?.id, 'morning');
  });

  it('moves on when the earliest stop is visited or skipped', () => {
    const morning = place({ id: 'morning', date: TODAY, startTime: '09:00', status: 'visited' });
    const skipped = place({
      id: 'skipped',
      date: TODAY,
      startTime: '12:00',
      status: 'skipped',
    });
    const afternoon = place({ id: 'afternoon', date: TODAY, startTime: '15:00' });
    const tomorrow = place({ id: 'tomorrow', date: '2027-04-11', startTime: '08:00' });

    assert.equal(findNextStop([morning, skipped, tomorrow, afternoon], TODAY)?.id, 'afternoon');

    afternoon.status = 'skipped';
    assert.equal(findNextStop([morning, skipped, tomorrow, afternoon], TODAY)?.id, 'tomorrow');
  });

  it('includes a stop scheduled today even when its time has no clock attached', () => {
    const untimed = place({ id: 'wander', date: TODAY, sequenceOrder: 1 });
    const tomorrow = place({ id: 'tomorrow', date: '2027-04-11', sequenceOrder: 0 });

    assert.equal(findNextStop([tomorrow, untimed], TODAY)?.id, 'wander');
  });

  it('does not mutate the list it was given', () => {
    const places = [
      place({ id: 'b', date: TODAY, startTime: '15:00' }),
      place({ id: 'a', date: TODAY, startTime: '09:00' }),
    ];
    const snapshot = places.map((stop) => stop.id);

    findNextStop(places, TODAY);

    assert.deepEqual(
      places.map((stop) => stop.id),
      snapshot,
    );
  });
});
