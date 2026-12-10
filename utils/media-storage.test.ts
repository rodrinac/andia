/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { MediaItem } from '../types/trip.ts';
import {
  buildPlaceMediaDirectoryUri,
  buildStoredFileName,
  getPersistenceFailureMessage,
  inferFileExtension,
  isManagedMediaUri,
  joinUri,
  normalizeDirectoryUri,
  persistMediaFiles,
  removeAllStoredMedia,
  removeStoredMediaFiles,
  sanitizePathSegment,
  type MediaStorageAdapter,
} from './media-storage.ts';

const ROOT = 'file:///data/user/0/app/files/media';

function createItem(overrides: Partial<MediaItem> = {}): MediaItem {
  return {
    id: 'media-1',
    placePinId: 'place-1',
    type: 'photo',
    uri: 'file:///cache/IMG_0001.jpg',
    createdAt: '2026-12-05T10:00:00.000Z',
    sortOrder: 0,
    ...overrides,
  };
}

interface RecordedAdapter extends MediaStorageAdapter {
  calls: string[];
  failCopyFor?: string;
  failEnsure?: boolean;
}

function createAdapter(): RecordedAdapter {
  const adapter: RecordedAdapter = {
    calls: [],
    ensureDirectory(uri) {
      if (adapter.failEnsure) throw new Error('ensure failed');
      adapter.calls.push(`ensure:${uri}`);
    },
    copyFile(source, destination) {
      if (adapter.failCopyFor && source === adapter.failCopyFor) throw new Error('copy failed');
      adapter.calls.push(`copy:${source}->${destination}`);
    },
    deleteFile(uri) {
      adapter.calls.push(`delete:${uri}`);
    },
    deleteDirectory(uri) {
      adapter.calls.push(`deleteDir:${uri}`);
    },
  };
  return adapter;
}

describe('sanitizePathSegment', () => {
  it('turns ids into portable folder names', () => {
    assert.equal(sanitizePathSegment('1733-abcDEF_1'), '1733-abcDEF_1');
    assert.equal(sanitizePathSegment('../../etc/passwd'), 'etc_passwd');
    assert.equal(sanitizePathSegment('trip 42'), 'trip_42');
  });

  it('falls back when nothing usable is left', () => {
    assert.equal(sanitizePathSegment('   '), 'unknown');
    assert.equal(sanitizePathSegment('///'), 'unknown');
    assert.equal(sanitizePathSegment('', 'place'), 'place');
  });
});

describe('media directory URIs', () => {
  it('nests one folder per trip and place under the media root', () => {
    assert.equal(
      buildPlaceMediaDirectoryUri(`${ROOT}/`, 'trip-rome', 'place-colosseum'),
      `${ROOT}/trip-rome/place-colosseum/`,
    );
  });

  it('normalizes trailing slashes and joins file names', () => {
    assert.equal(normalizeDirectoryUri(`${ROOT}///`), ROOT);
    assert.equal(joinUri(`${ROOT}/trip/place/`, 'shot.jpg'), `${ROOT}/trip/place/shot.jpg`);
  });

  it('builds stored names from the media id and extension', () => {
    assert.equal(buildStoredFileName('1733-abc', '.png'), '1733-abc.png');
    assert.equal(buildStoredFileName('a/b', '.jpg'), 'a_b.jpg');
  });
});

describe('inferFileExtension', () => {
  it('prefers the picked file name extension', () => {
    assert.equal(inferFileExtension({ fileName: 'IMG_1.HEIC' }, 'photo'), '.heic');
    assert.equal(inferFileExtension({ fileName: 'clip.MOV' }, 'video'), '.mov');
  });

  it('falls back to MIME type and then the media type', () => {
    assert.equal(inferFileExtension({ mimeType: 'image/png' }, 'photo'), '.png');
    assert.equal(inferFileExtension({ mimeType: 'video/quicktime' }, 'video'), '.mov');
    assert.equal(inferFileExtension({}, 'photo'), '.jpg');
    assert.equal(inferFileExtension({}, 'video'), '.mp4');
  });

  it('never assigns a video container to a photo', () => {
    assert.equal(inferFileExtension({ fileName: 'clip.mp4' }, 'photo'), '.jpg');
  });
});

describe('isManagedMediaUri', () => {
  it('accepts only files inside the app media folder', () => {
    assert.equal(isManagedMediaUri(`${ROOT}/trip/place/a.jpg`, ROOT), true);
    assert.equal(isManagedMediaUri(`${ROOT}-other/a.jpg`, ROOT), false);
    assert.equal(isManagedMediaUri('blob:http://localhost/123', ROOT), false);
    assert.equal(isManagedMediaUri('file:///cache/IMG_1.jpg', ROOT), false);
    assert.equal(isManagedMediaUri('', ROOT), false);
  });
});

describe('persistMediaFiles', () => {
  it('copies each asset into the trip/place folder and stores the durable URI', () => {
    const adapter = createAdapter();
    const result = persistMediaFiles({
      adapter,
      rootUri: ROOT,
      tripId: 'trip-rome',
      placePinId: 'place-colosseum',
      entries: [
        {
          item: createItem(),
          asset: { uri: 'file:///cache/IMG_0001.jpg', fileName: 'IMG_0001.jpg' },
        },
        {
          item: createItem({
            id: 'media-2',
            type: 'video',
            uri: 'file:///cache/clip.mov',
            sortOrder: 1,
          }),
          asset: { uri: 'file:///cache/clip.mov', fileName: 'clip.mov' },
        },
      ],
    });

    assert.deepEqual(result.failedIds, []);
    assert.equal(result.items[0].uri, `${ROOT}/trip-rome/place-colosseum/media-1.jpg`);
    assert.equal(result.items[1].uri, `${ROOT}/trip-rome/place-colosseum/media-2.mov`);
    assert.deepEqual(adapter.calls, [
      `ensure:${ROOT}`,
      `ensure:${ROOT}/trip-rome/place-colosseum/`,
      `copy:file:///cache/IMG_0001.jpg->${ROOT}/trip-rome/place-colosseum/media-1.jpg`,
      `copy:file:///cache/clip.mov->${ROOT}/trip-rome/place-colosseum/media-2.mov`,
    ]);
  });

  it('keeps the picker URI and reports the item when a copy fails', () => {
    const adapter = createAdapter();
    adapter.failCopyFor = 'file:///cache/IMG_0001.jpg';

    const result = persistMediaFiles({
      adapter,
      rootUri: ROOT,
      tripId: 'trip-rome',
      placePinId: 'place-colosseum',
      entries: [{ item: createItem(), asset: { uri: 'file:///cache/IMG_0001.jpg' } }],
    });

    assert.deepEqual(result.failedIds, ['media-1']);
    assert.equal(result.items[0].uri, 'file:///cache/IMG_0001.jpg');
  });

  it('still attaches media when the folder cannot be created', () => {
    const adapter = createAdapter();
    adapter.failEnsure = true;

    const result = persistMediaFiles({
      adapter,
      rootUri: ROOT,
      tripId: 'trip-rome',
      placePinId: 'place-colosseum',
      entries: [
        { item: createItem(), asset: { uri: 'file:///cache/IMG_0001.jpg' } },
        {
          item: createItem({ id: 'media-2', uri: 'file:///cache/IMG_0002.jpg' }),
          asset: { uri: 'file:///cache/IMG_0002.jpg' },
        },
      ],
    });

    assert.deepEqual(result.failedIds, ['media-1', 'media-2']);
    assert.deepEqual(
      result.items.map((item) => item.uri),
      ['file:///cache/IMG_0001.jpg', 'file:///cache/IMG_0002.jpg'],
    );
  });

  it('returns an empty result for no entries', () => {
    const adapter = createAdapter();
    const result = persistMediaFiles({
      adapter,
      rootUri: ROOT,
      tripId: 'trip-rome',
      placePinId: 'place-colosseum',
      entries: [],
    });

    assert.deepEqual(result, { items: [], failedIds: [] });
    assert.deepEqual(adapter.calls, []);
  });
});

describe('removeStoredMediaFiles', () => {
  it('deletes only app-owned files, once each, and ignores failures', () => {
    const adapter = createAdapter();
    const managed = `${ROOT}/trip-rome/place-colosseum/media-1.jpg`;
    adapter.deleteFile = (uri) => {
      adapter.calls.push(`delete:${uri}`);
      throw new Error('locked');
    };

    removeStoredMediaFiles(adapter, ROOT, [managed, managed, 'blob:http://localhost/1']);

    assert.deepEqual(adapter.calls, [`delete:${managed}`]);
  });
});

describe('removeAllStoredMedia', () => {
  it('removes the media root folder', () => {
    const adapter = createAdapter();
    removeAllStoredMedia(adapter, `${ROOT}/`);
    assert.deepEqual(adapter.calls, [`deleteDir:${ROOT}`]);
  });
});

describe('getPersistenceFailureMessage', () => {
  it('explains the risk for one or many failed items', () => {
    assert.match(getPersistenceFailureMessage(1), /^1 item could not be saved/);
    assert.match(getPersistenceFailureMessage(3), /^3 items could not be saved/);
  });
});
