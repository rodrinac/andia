/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { CATEGORY_CONFIG } from '../types/trip.ts';
import type { TripMapPin } from './map-viewport.ts';
import { appleMarkerSymbol, pinCallout, pinMarkerHtml } from './pin-marker.ts';

function pin(overrides: Partial<TripMapPin> = {}): TripMapPin & {
  coordinates: { latitude: number; longitude: number };
} {
  return {
    id: 'colosseum',
    title: 'Colosseum',
    color: '#8839ef',
    icon: 'star',
    status: 'planned',
    coordinates: { latitude: 41.89021, longitude: 12.492231 },
    ...overrides,
  };
}

describe('pinMarkerHtml', () => {
  it('draws every category in its own color and icon', () => {
    for (const [category, config] of Object.entries(CATEGORY_CONFIG)) {
      const { html, size } = pinMarkerHtml(
        pin({
          id: category,
          title: config.label,
          color: config.color,
          icon: config.icon,
        }),
      );

      assert.equal(size, 28);
      assert.match(html, new RegExp(`data-color="${config.color}"`));
      assert.match(html, new RegExp(`data-icon="${config.icon}"`));
      assert.match(html, new RegExp(`background:${config.color}`));
      assert.match(html, new RegExp(`data-icon="${config.icon}"`));
      assert.match(html, /data-status="planned"/);
      assert.equal(html.includes('map-marker-badge'), false);
      assert.equal(html.includes('map-marker-slash'), false);
    }
  });

  it('makes the next stop larger and keeps the category color', () => {
    const { html, size } = pinMarkerHtml(pin({ emphasized: true }));

    assert.equal(size, 36);
    assert.match(html, /data-emphasized="true"/);
    assert.match(html, /andia-marker-next/);
    assert.match(html, /data-color="#8839ef"/);
    assert.match(html, /data-icon="star"/);
    assert.match(html, /aria-label="Up next: Colosseum"/);
  });

  it('badges a visited stop without dropping its category glyph', () => {
    const { html, size } = pinMarkerHtml(pin({ status: 'visited', emphasized: true }));

    assert.equal(size, 28);
    assert.match(html, /data-status="visited"/);
    assert.match(html, /data-emphasized="false"/);
    assert.match(html, /data-testid="map-marker-badge"/);
    assert.match(html, /data-icon="star"/);
    assert.match(html, /aria-label="Colosseum, visited"/);
  });

  it('fades and slashes a skipped stop', () => {
    const { html } = pinMarkerHtml(
      pin({ status: 'skipped', color: '#fe640b', icon: 'restaurant' }),
    );

    assert.match(html, /data-status="skipped"/);
    assert.match(html, /data-icon="restaurant"/);
    assert.match(html, /background:#fe640b/);
    assert.match(html, /data-testid="map-marker-slash"/);
    assert.match(html, /opacity:\.5/);
    assert.match(html, /aria-label="Colosseum, skipped"/);
  });

  it('escapes the title and ignores a color that is not a hex', () => {
    const { html } = pinMarkerHtml(
      pin({ id: 'a<b', title: 'A & B "c"', color: 'red;background:url(x)' }),
    );

    assert.match(html, /data-title="A &amp; B &quot;c&quot;"/);
    assert.match(html, /background:#8839ef/);
    assert.equal(html.includes('a<b'), false);
    assert.equal(html.includes('url(x)'), false);
  });

  it('plots the saved coordinate', () => {
    const { html } = pinMarkerHtml(pin());
    assert.match(html, /data-latitude="41.89021"/);
    assert.match(html, /data-longitude="12.492231"/);
  });
});

describe('appleMarkerSymbol', () => {
  it('uses the category symbol, a check when visited, and an x when skipped', () => {
    assert.equal(appleMarkerSymbol(pin()), 'star.fill');
    assert.equal(appleMarkerSymbol(pin({ icon: 'hotel' })), 'bed.double.fill');
    assert.equal(appleMarkerSymbol(pin({ icon: 'restaurant' })), 'fork.knife');
    assert.equal(appleMarkerSymbol(pin({ icon: 'tram' })), 'tram.fill');
    assert.equal(appleMarkerSymbol(pin({ emphasized: true })), 'star.circle.fill');
    assert.equal(appleMarkerSymbol(pin({ status: 'visited' })), 'checkmark.circle.fill');
    assert.equal(
      appleMarkerSymbol(pin({ status: 'skipped', icon: 'lightbulb' })),
      'xmark.circle.fill',
    );
    assert.equal(appleMarkerSymbol(pin({ icon: 'nope' })), 'mappin.and.ellipse');
  });
});

describe('pinCallout', () => {
  it('puts the visit state ahead of the time and city', () => {
    assert.deepEqual(
      pinCallout({
        title: 'Trattoria',
        subtitle: '15:00 · Rome',
        status: 'skipped',
        emphasized: false,
      }),
      { title: 'Trattoria', snippet: 'Skipped · 15:00 · Rome' },
    );
    assert.deepEqual(pinCallout({ title: 'Colosseum', status: 'planned', emphasized: true }), {
      title: 'Colosseum',
      snippet: 'Up next',
    });
    assert.deepEqual(pinCallout({ title: 'Forum', status: 'planned' }), {
      title: 'Forum',
      snippet: undefined,
    });
  });
});
