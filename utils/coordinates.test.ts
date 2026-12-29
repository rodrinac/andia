/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  formatCoordinates,
  normalizeCoordinates,
  parseCoordinates,
  resolveCoordinates,
} from './coordinates.ts';

const COLOSSEUM = { latitude: 41.89021, longitude: 12.492231 };

describe('parseCoordinates', () => {
  it('reads decimal pairs and labeled coordinates', () => {
    assert.deepEqual(parseCoordinates('41.89021, 12.492231'), COLOSSEUM);
    assert.deepEqual(parseCoordinates('41.89021,12.492231'), COLOSSEUM);
    assert.deepEqual(parseCoordinates('(41.89021, 12.492231)'), COLOSSEUM);
    assert.deepEqual(parseCoordinates('41.89021 12.492231'), COLOSSEUM);
    assert.deepEqual(parseCoordinates('lat: 41.89021 lng: 12.492231'), COLOSSEUM);
    assert.deepEqual(parseCoordinates('latitude 41.89021, longitude 12.492231'), COLOSSEUM);
    assert.deepEqual(parseCoordinates('geo:41.89021,12.492231'), COLOSSEUM);
  });

  it('prefers the place pin in a Google Maps link over the camera center', () => {
    const link =
      'https://www.google.com/maps/place/Colosseum/@41.900000,12.500000,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d41.89021!4d12.492231';
    assert.deepEqual(parseCoordinates(link), COLOSSEUM);
    assert.deepEqual(
      parseCoordinates('See https://www.google.com/maps/@41.89021,12.492231,17z.'),
      COLOSSEUM,
    );
    assert.deepEqual(parseCoordinates('https://maps.google.com/?q=41.89021,12.492231'), COLOSSEUM);
    assert.deepEqual(
      parseCoordinates('https://www.google.com/maps/search/?api=1&query=41.89021,12.492231'),
      COLOSSEUM,
    );
    assert.deepEqual(
      parseCoordinates('https://www.google.com/maps?daddr=41.89021,12.492231'),
      COLOSSEUM,
    );
    assert.deepEqual(parseCoordinates('www.google.com/maps/@41.89021,12.492231,17z'), COLOSSEUM);
  });

  it('reads OpenStreetMap marker and map hash links', () => {
    assert.deepEqual(
      parseCoordinates(
        'https://www.openstreetmap.org/?mlat=41.89021&mlon=12.492231#map=17/41.9/12.5',
      ),
      COLOSSEUM,
    );
    assert.deepEqual(
      parseCoordinates('https://openstreetmap.org/#map=16/41.89021/12.492231'),
      COLOSSEUM,
    );
    assert.deepEqual(parseCoordinates('openstreetmap.org/#map=16/41.89021/12.492231'), COLOSSEUM);
    assert.equal(parseCoordinates('https://www.openstreetmap.org/#map=16/95/12'), null);
    assert.equal(parseCoordinates('https://www.openstreetmap.org/?mlat=41.89&mlon=200'), null);
    assert.equal(parseCoordinates('https://notopenstreetmap.org/#map=16/41.89021/12.492231'), null);
  });

  it('rejects empty text, place names, and out-of-range numbers', () => {
    assert.equal(parseCoordinates(''), null);
    assert.equal(parseCoordinates('beside the fountain'), null);
    assert.equal(parseCoordinates('41.89021'), null);
    assert.equal(parseCoordinates('41.89021, 12.492231, extra'), null);
    assert.equal(parseCoordinates('91, 12'), null);
    assert.equal(parseCoordinates('41.89, 181'), null);
    assert.equal(parseCoordinates('https://example.com/?q=41.89021,12.492231'), null);
    assert.equal(parseCoordinates('https://example.com/@41.89021,12.492231'), null);
    assert.equal(parseCoordinates('https://maps.app.goo.gl/abc'), null);
  });
});

describe('formatCoordinates', () => {
  it('keeps six decimals and strips trailing zeros', () => {
    assert.equal(formatCoordinates(COLOSSEUM), '41.89021, 12.492231');
    assert.equal(formatCoordinates({ latitude: 41.5, longitude: -12.5 }), '41.5, -12.5');
    assert.equal(formatCoordinates({ latitude: -0.0000001, longitude: -0 }), '0, 0');
    assert.deepEqual(parseCoordinates(formatCoordinates(COLOSSEUM)), COLOSSEUM);
  });
});

describe('normalizeCoordinates', () => {
  it('drops a coordinate outside the valid range', () => {
    assert.deepEqual(normalizeCoordinates(COLOSSEUM), COLOSSEUM);
    assert.equal(normalizeCoordinates(undefined), undefined);
    assert.equal(normalizeCoordinates({ latitude: 120, longitude: 12 }), undefined);
  });
});

describe('resolveCoordinates', () => {
  it('does not fetch a coordinate that is already in the text', async () => {
    let calls = 0;
    const original = globalThis.fetch;
    globalThis.fetch = (async () => {
      calls += 1;
      return { url: '' };
    }) as unknown as typeof fetch;
    try {
      assert.deepEqual(await resolveCoordinates('41.89021, 12.492231'), COLOSSEUM);
      assert.equal(calls, 0);
      assert.equal(await resolveCoordinates('https://example.com'), null);
      assert.equal(calls, 0);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('follows a short Google Maps link to its coordinate', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () => ({
      url: 'https://www.google.com/maps/@41.89021,12.492231,17z',
    })) as unknown as typeof fetch;
    try {
      assert.deepEqual(await resolveCoordinates('https://maps.app.goo.gl/abc'), COLOSSEUM);
      assert.deepEqual(await resolveCoordinates('https://goo.gl/maps/abc'), COLOSSEUM);
    } finally {
      globalThis.fetch = original;
    }
  });

  it('returns null when a short link cannot be opened', async () => {
    const original = globalThis.fetch;
    globalThis.fetch = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    try {
      assert.equal(await resolveCoordinates('https://goo.gl/maps/abc'), null);
      assert.equal(await resolveCoordinates('https://goo.gl/not-maps'), null);
    } finally {
      globalThis.fetch = original;
    }
  });
});
