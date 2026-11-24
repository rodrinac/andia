/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { PlacePin } from '@/types/trip';

import {
  getMoveBlock,
  getMoveBlockInDay,
  moveStop,
  orderDayStops,
  placeStop,
  sortItinerary,
} from './stop-order.ts';

const DAY = '2027-04-10';

function place(overrides: Partial<PlacePin> & Pick<PlacePin, 'id'>): PlacePin {
  return {
    tripId: 'trip-1',
    title: overrides.id,
    city: 'Rome',
    category: 'attraction',
    date: DAY,
    sequenceOrder: 0,
    status: 'planned',
    ...overrides,
  };
}

const ids = (stops: readonly PlacePin[]) => stops.map((stop) => stop.id);

/** The day as the timeline shows it, after an operation returned new places. */
const dayOrder = (places: readonly PlacePin[], date = DAY) =>
  ids(orderDayStops(places.filter((stop) => stop.date === date)));

describe('sortItinerary', () => {
  it('orders by date, then time, then sequence', () => {
    const laterDay = place({ id: 'later-day', date: '2027-04-11', startTime: '08:00' });
    const afternoon = place({ id: 'afternoon', startTime: '15:00', sequenceOrder: 0 });
    const morning = place({ id: 'morning', startTime: '09:00', sequenceOrder: 5 });
    const sameTimeEarlier = place({ id: 'same-early', startTime: '15:00', sequenceOrder: 1 });
    const sameTimeLater = place({ id: 'same-late', startTime: '15:00', sequenceOrder: 2 });

    assert.deepEqual(
      ids(sortItinerary([laterDay, sameTimeLater, afternoon, morning, sameTimeEarlier])),
      ['morning', 'afternoon', 'same-early', 'same-late', 'later-day'],
    );
  });

  it('keeps an untimed stop in its own slot instead of inventing a time', () => {
    const timed = place({ id: 'timed', startTime: '09:00', sequenceOrder: 2 });
    const untimed = place({ id: 'untimed', sequenceOrder: 0 });

    assert.deepEqual(ids(sortItinerary([timed, untimed])), ['untimed', 'timed']);
  });

  it('stays consistent when timed and untimed stops interleave', () => {
    // A pairwise "time if both have one, else sequence" comparator loops on this set:
    // walk(2) > afternoon(1) by slot, morning(3) > walk(2) by slot, afternoon > morning by time.
    const afternoon = place({ id: 'afternoon', startTime: '15:00', sequenceOrder: 1 });
    const walk = place({ id: 'walk', sequenceOrder: 2 });
    const morning = place({ id: 'morning', startTime: '09:00', sequenceOrder: 3 });

    const expected = ['morning', 'walk', 'afternoon'];
    assert.deepEqual(ids(sortItinerary([afternoon, walk, morning])), expected);
    assert.deepEqual(ids(sortItinerary([morning, afternoon, walk])), expected);
    assert.deepEqual(ids(sortItinerary([walk, morning, afternoon])), expected);
  });

  it('does not mutate the list it was given', () => {
    const places = [place({ id: 'b', startTime: '15:00' }), place({ id: 'a', startTime: '09:00' })];
    sortItinerary(places);
    assert.deepEqual(ids(places), ['b', 'a']);
  });
});

describe('moveStop', () => {
  const coffee = place({ id: 'coffee', sequenceOrder: 0 });
  const colosseum = place({ id: 'colosseum', startTime: '09:00', sequenceOrder: 1 });
  const gelato = place({ id: 'gelato', sequenceOrder: 2 });
  const pantheon = place({ id: 'pantheon', startTime: '15:00', sequenceOrder: 3 });
  const tomorrow = place({ id: 'tomorrow', date: '2027-04-11', sequenceOrder: 0 });
  const places = [pantheon, gelato, tomorrow, colosseum, coffee];

  it('moves an untimed stop past a timed one, in both directions', () => {
    const down = moveStop(places, 'coffee', 'down');
    assert.deepEqual(dayOrder(down), ['colosseum', 'coffee', 'gelato', 'pantheon']);

    const up = moveStop(places, 'gelato', 'up');
    assert.deepEqual(dayOrder(up), ['coffee', 'gelato', 'colosseum', 'pantheon']);
  });

  it('moves a timed stop past an untimed one without breaking time order', () => {
    const moved = moveStop(places, 'colosseum', 'down');
    assert.deepEqual(dayOrder(moved), ['coffee', 'gelato', 'colosseum', 'pantheon']);
  });

  it('renumbers the day so the new order survives a reload', () => {
    const moved = moveStop(places, 'gelato', 'down');
    const reloaded = JSON.parse(JSON.stringify(moved)) as PlacePin[];
    assert.deepEqual(dayOrder(reloaded), ['coffee', 'colosseum', 'pantheon', 'gelato']);
    assert.deepEqual(
      orderDayStops(reloaded.filter((stop) => stop.date === DAY)).map((s) => s.sequenceOrder),
      [0, 1, 2, 3],
    );
  });

  it('leaves other days and trips alone', () => {
    const moved = moveStop(places, 'coffee', 'down');
    assert.equal(
      moved.find((stop) => stop.id === 'tomorrow'),
      tomorrow,
    );
  });

  it('refuses to swap two stops with different times', () => {
    const lunch = place({ id: 'lunch', startTime: '13:00', sequenceOrder: 0 });
    const tour = place({ id: 'tour', startTime: '16:00', sequenceOrder: 1 });

    assert.equal(getMoveBlock([lunch, tour], 'lunch', 'down'), 'time');
    assert.deepEqual(dayOrder(moveStop([lunch, tour], 'lunch', 'down')), ['lunch', 'tour']);
  });

  it('swaps two stops that share a start time', () => {
    const a = place({ id: 'a', startTime: '10:00', sequenceOrder: 0 });
    const b = place({ id: 'b', startTime: '10:00', sequenceOrder: 1 });

    assert.equal(getMoveBlock([a, b], 'a', 'down'), null);
    assert.deepEqual(dayOrder(moveStop([a, b], 'a', 'down')), ['b', 'a']);
  });

  it('reports the ends of the day', () => {
    assert.equal(getMoveBlock(places, 'coffee', 'up'), 'edge');
    assert.equal(getMoveBlock(places, 'pantheon', 'down'), 'edge');
    assert.equal(getMoveBlock(places, 'tomorrow', 'up'), 'edge');
    assert.equal(getMoveBlock(places, 'missing', 'up'), 'edge');
  });

  it('answers the same per-day as for the whole list', () => {
    for (const date of [DAY, '2027-04-11']) {
      const day = orderDayStops(places.filter((stop) => stop.date === date));
      day.forEach((stop, index) => {
        for (const direction of ['up', 'down'] as const) {
          assert.equal(
            getMoveBlockInDay(day, index, direction),
            getMoveBlock(places, stop.id, direction),
            `${stop.id} ${direction}`,
          );
        }
      });
    }
  });

  it('every allowed move lands where the timeline will show it', () => {
    for (const stop of places) {
      for (const direction of ['up', 'down'] as const) {
        if (getMoveBlock(places, stop.id, direction)) continue;
        const before = dayOrder(places, stop.date);
        const after = dayOrder(moveStop(places, stop.id, direction), stop.date);
        const i = before.indexOf(stop.id);
        const j = direction === 'up' ? i - 1 : i + 1;
        [before[i], before[j]] = [before[j], before[i]];
        assert.deepEqual(after, before, `${stop.id} ${direction}`);
      }
    }
  });
});

describe('placeStop', () => {
  const coffee = place({ id: 'coffee', sequenceOrder: 0 });
  const pantheon = place({ id: 'pantheon', startTime: '15:00', sequenceOrder: 1 });
  const gelato = place({ id: 'gelato', sequenceOrder: 2 });

  it('slots a new timed stop before the first later one', () => {
    const colosseum = place({ id: 'colosseum', startTime: '09:00' });
    assert.deepEqual(dayOrder(placeStop([coffee, pantheon, gelato], colosseum)), [
      'coffee',
      'colosseum',
      'pantheon',
      'gelato',
    ]);
  });

  it('puts a new untimed stop or the latest timed stop last', () => {
    const walk = place({ id: 'walk' });
    assert.deepEqual(dayOrder(placeStop([coffee, pantheon, gelato], walk)), [
      'coffee',
      'pantheon',
      'gelato',
      'walk',
    ]);

    const dinner = place({ id: 'dinner', startTime: '20:00' });
    assert.deepEqual(dayOrder(placeStop([coffee, pantheon, gelato], dinner)), [
      'coffee',
      'pantheon',
      'gelato',
      'dinner',
    ]);
  });

  it('re-slots an edited stop that moved to another day', () => {
    const moved = { ...coffee, date: '2027-04-11' };
    const tomorrow = place({ id: 'tomorrow', date: '2027-04-11', sequenceOrder: 0 });
    const result = placeStop([coffee, pantheon, gelato, tomorrow], moved);

    assert.equal(result.length, 4);
    assert.deepEqual(dayOrder(result), ['pantheon', 'gelato']);
    assert.deepEqual(dayOrder(result, '2027-04-11'), ['tomorrow', 'coffee']);
  });
});
