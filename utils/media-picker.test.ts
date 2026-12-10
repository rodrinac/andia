/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MAX_MEDIA_PER_PLACE } from '../store/trip-state.ts';
import {
  buildMediaItemsFromAssets,
  buildPickerOptions,
  getLimitReachedMessage,
  getPartialLimitMessage,
  getPermissionDeniedFeedback,
  getPickerErrorMessage,
  remainingMediaSlots,
  resolveMediaType,
} from './media-picker.ts';

describe('remainingMediaSlots', () => {
  it('computes open slots up to the 4-item per-place limit', () => {
    assert.equal(remainingMediaSlots(0), MAX_MEDIA_PER_PLACE);
    assert.equal(remainingMediaSlots(1), 3);
    assert.equal(remainingMediaSlots(4), 0);
    assert.equal(remainingMediaSlots(6), 0);
    assert.equal(remainingMediaSlots(-2), MAX_MEDIA_PER_PLACE);
  });
});

describe('resolveMediaType', () => {
  it('classifies picker asset types, MIME types, and file extensions accurately', () => {
    assert.equal(resolveMediaType({ type: 'image', uri: 'file:///a.jpg' }), 'photo');
    assert.equal(resolveMediaType({ type: 'livePhoto', uri: 'file:///a.heic' }), 'photo');
    assert.equal(resolveMediaType({ type: 'video', uri: 'file:///clip.mp4' }), 'video');
    assert.equal(resolveMediaType({ type: 'pairedVideo', uri: 'file:///clip.mov' }), 'video');

    assert.equal(
      resolveMediaType({ type: null, mimeType: 'video/quicktime', uri: 'blob:http://app/1' }),
      'video',
    );
    assert.equal(
      resolveMediaType({ type: null, mimeType: 'image/png', uri: 'blob:http://app/2' }),
      'photo',
    );

    assert.equal(resolveMediaType({ fileName: 'colosseum.MOV', uri: 'content://123' }), 'video');
    assert.equal(resolveMediaType({ uri: 'file:///trip/sunset.mp4?t=1' }), 'video');
    assert.equal(resolveMediaType({ uri: 'file:///trip/unknown' }), 'photo');
  });
});

describe('buildPickerOptions', () => {
  it('enables photo and video support for both camera and gallery', () => {
    const cameraOptions = buildPickerOptions('camera', 4);
    assert.deepEqual(cameraOptions.mediaTypes, ['images', 'videos']);
    assert.equal('allowsMultipleSelection' in cameraOptions, false);

    const multiGallery = buildPickerOptions('gallery', 3);
    assert.deepEqual(multiGallery.mediaTypes, ['images', 'videos']);
    assert.equal(multiGallery.allowsMultipleSelection, true);
    assert.equal(multiGallery.selectionLimit, 3);
    assert.equal(multiGallery.orderedSelection, true);

    const singleGallery = buildPickerOptions('gallery', 1);
    assert.equal(singleGallery.allowsMultipleSelection, false);
    assert.equal(singleGallery.selectionLimit, 1);
  });
});

describe('buildMediaItemsFromAssets', () => {
  it('creates ordered photo and video items and caps selections to remaining slots', () => {
    let seq = 0;
    const result = buildMediaItemsFromAssets({
      placePinId: 'place-colosseum',
      existingCount: 2,
      createId: () => `media-${++seq}`,
      nowIso: () => '2027-04-10T10:30:00.000Z',
      assets: [
        { uri: 'file:///one.jpg', type: 'image' },
        { uri: '', type: 'image' },
        { uri: 'file:///two.mp4', type: 'video' },
        { uri: 'file:///three.jpg', type: 'image' },
      ],
    });

    assert.equal(result.skippedInvalid, 1);
    assert.equal(result.skippedDueToLimit, 1);
    assert.deepEqual(result.items, [
      {
        id: 'media-1',
        placePinId: 'place-colosseum',
        type: 'photo',
        uri: 'file:///one.jpg',
        createdAt: '2027-04-10T10:30:00.000Z',
        sortOrder: 2,
      },
      {
        id: 'media-2',
        placePinId: 'place-colosseum',
        type: 'video',
        uri: 'file:///two.mp4',
        createdAt: '2027-04-10T10:30:00.000Z',
        sortOrder: 3,
      },
    ]);
  });

  it('returns no items when the stop is already at the 4-item cap', () => {
    const result = buildMediaItemsFromAssets({
      placePinId: 'place-1',
      existingCount: 4,
      createId: () => 'unused',
      assets: [{ uri: 'file:///extra.jpg', type: 'image' }],
    });

    assert.deepEqual(result.items, []);
    assert.deepEqual(result.acceptedAssets, []);
    assert.equal(result.skippedDueToLimit, 1);
    assert.equal(result.skippedInvalid, 0);
  });

  it('returns accepted assets in the same order as the created items for disk copies', () => {
    const result = buildMediaItemsFromAssets({
      placePinId: 'place-1',
      existingCount: 0,
      createId: (() => {
        let n = 0;
        return () => `media-${++n}`;
      })(),
      assets: [
        { uri: 'file:///first.png', type: 'image', fileName: 'first.png' },
        { uri: 'file:///second.mp4', type: 'video', fileName: 'second.mp4' },
      ],
    });

    assert.deepEqual(
      result.items.map((item) => item.uri),
      ['file:///first.png', 'file:///second.mp4'],
    );
    assert.deepEqual(
      result.acceptedAssets.map((asset) => asset.fileName),
      ['first.png', 'second.mp4'],
    );
  });
});

describe('permission and error messaging', () => {
  it('gives clear retry or settings guidance when permissions are denied', () => {
    const retryCamera = getPermissionDeniedFeedback('camera', true);
    assert.equal(retryCamera.tone, 'error');
    assert.equal(retryCamera.canOpenSettings, false);
    assert.match(retryCamera.message, /Camera/i);

    const blockedCamera = getPermissionDeniedFeedback('camera', false);
    assert.equal(blockedCamera.canOpenSettings, true);
    assert.match(blockedCamera.message, /Settings/i);

    const retryGallery = getPermissionDeniedFeedback('gallery', true);
    assert.equal(retryGallery.canOpenSettings, false);
    assert.match(retryGallery.message, /Photo library/i);

    const blockedGallery = getPermissionDeniedFeedback('gallery', false);
    assert.equal(blockedGallery.canOpenSettings, true);
    assert.match(blockedGallery.message, /Settings/i);
  });

  it('formats limit and picker error messages cleanly', () => {
    assert.match(getLimitReachedMessage(4), /4 of 4/);
    assert.equal(
      getPartialLimitMessage(1, 1, 4),
      'Added 1 item. 1 extra item was skipped because each stop holds up to 4.',
    );
    assert.equal(
      getPartialLimitMessage(2, 3, 4),
      'Added 2 items. 3 extra items were skipped because each stop holds up to 4.',
    );
    assert.match(
      getPickerErrorMessage('gallery', new Error('Unsupported file type: application/pdf')),
      /Only photo and video/i,
    );
    assert.match(
      getPickerErrorMessage('camera', new Error('Camera not available on simulator')),
      /Gallery/i,
    );
  });
});
