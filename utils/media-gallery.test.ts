/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  MEDIA_CAPTION_MAX_LENGTH,
  moveMediaId,
  normalizeCaption,
  sortMediaForGallery,
} from './media-gallery.ts';

describe('moveMediaId', () => {
  it('swaps an id with its neighbour in both directions', () => {
    assert.deepEqual(moveMediaId(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c']);
    assert.deepEqual(moveMediaId(['a', 'b', 'c'], 'b', 1), ['a', 'c', 'b']);
  });

  it('leaves the order unchanged at the edges or for unknown ids', () => {
    assert.deepEqual(moveMediaId(['a', 'b'], 'a', -1), ['a', 'b']);
    assert.deepEqual(moveMediaId(['a', 'b'], 'b', 1), ['a', 'b']);
    assert.deepEqual(moveMediaId(['a', 'b'], 'z', 1), ['a', 'b']);
  });

  it('does not mutate the input', () => {
    const input = ['a', 'b'];
    moveMediaId(input, 'a', 1);
    assert.deepEqual(input, ['a', 'b']);
  });
});

describe('normalizeCaption', () => {
  it('trims and drops empty captions', () => {
    assert.equal(normalizeCaption('  Sunset  '), 'Sunset');
    assert.equal(normalizeCaption('   '), undefined);
  });

  it('caps long captions', () => {
    const long = 'x'.repeat(MEDIA_CAPTION_MAX_LENGTH + 10);
    assert.equal(normalizeCaption(long)?.length, MEDIA_CAPTION_MAX_LENGTH);
  });
});

describe('sortMediaForGallery', () => {
  it('orders items by sortOrder without mutating the input', () => {
    const base = { placePinId: 'p', type: 'photo' as const, uri: 'file:///x', createdAt: '' };
    const items = [
      { ...base, id: 'b', sortOrder: 1 },
      { ...base, id: 'a', sortOrder: 0 },
    ];
    assert.deepEqual(
      sortMediaForGallery(items).map((item) => item.id),
      ['a', 'b'],
    );
    assert.equal(items[0].id, 'b');
  });
});
