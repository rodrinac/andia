/// <reference types="node" />
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { MediaItem } from '../types/trip.ts';
import {
  buildIdbMediaUri,
  buildRelativeMediaPath,
  buildSharedMediaUri,
  buildStoredFileName,
  extractIdbMediaKey,
  formatMediaStorageUsage,
  getPersistenceFailureMessage,
  inferFileExtension,
  isEphemeralBlobUri,
  isIdbMediaUri,
  isManagedMediaUri,
  isRelativeMediaUri,
  isSafeRelativeMediaPath,
  isSharedMediaUri,
  joinUri,
  migrateLegacyAbsoluteMediaUri,
  normalizeDirectoryUri,
  parseSharedMediaUri,
  persistMediaFiles,
  removeAllStoredMedia,
  removeStoredMediaFiles,
  sanitizePathSegment,
  type MediaStorageAdapter,
} from './media-storage.ts';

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
  failSaveFor?: string;
  toStoredUri?: (relativePath: string) => string;
}

function createAdapter(
  toStoredUri: (relativePath: string) => string = (path) => path,
): RecordedAdapter {
  const adapter: RecordedAdapter = {
    calls: [],
    toStoredUri,
    async saveMedia(sourceUri, relativePath, mimeType) {
      if (adapter.failSaveFor && sourceUri === adapter.failSaveFor) {
        throw new Error('save failed');
      }
      adapter.calls.push(`save:${sourceUri}->${relativePath}:${mimeType ?? ''}`);
      return adapter.toStoredUri ? adapter.toStoredUri(relativePath) : relativePath;
    },
    async deleteMedia(storedUri) {
      adapter.calls.push(`delete:${storedUri}`);
    },
    async clearAll() {
      adapter.calls.push('clearAll');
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

describe('media path and URI helpers', () => {
  it('builds portable relative paths and idb URIs', () => {
    const relative = buildRelativeMediaPath('trip-rome', 'place-colosseum', 'media-1.jpg');
    assert.equal(relative, 'media/trip-rome/place-colosseum/media-1.jpg');
    assert.equal(buildIdbMediaUri(relative), 'idb://media/trip-rome/place-colosseum/media-1.jpg');
    assert.equal(extractIdbMediaKey('idb://media/trip-rome/place-colosseum/media-1.jpg'), relative);
    assert.equal(extractIdbMediaKey('idb://../secret.jpg'), null);
    assert.equal(extractIdbMediaKey(relative), null);
  });

  it('normalizes trailing slashes and joins file names', () => {
    assert.equal(normalizeDirectoryUri('file:///root///'), 'file:///root');
    assert.equal(
      joinUri('file:///root/trip/place/', 'shot.jpg'),
      'file:///root/trip/place/shot.jpg',
    );
  });

  it('builds stored names from the media id and extension', () => {
    assert.equal(buildStoredFileName('1733-abc', '.png'), '1733-abc.png');
    assert.equal(buildStoredFileName('a/b', '.jpg'), 'a_b.jpg');
  });

  it('validates safe relative media paths and rejects traversal', () => {
    assert.equal(isSafeRelativeMediaPath('media/trip-1/place-1/a.jpg'), true);
    assert.equal(isSafeRelativeMediaPath('media/trip-1/../secret.jpg'), false);
    assert.equal(isSafeRelativeMediaPath('media/./a.jpg'), false);
    assert.equal(isSafeRelativeMediaPath('media//a.jpg'), false);
    assert.equal(isSafeRelativeMediaPath('media/trip\\a.jpg'), false);
    assert.equal(isSafeRelativeMediaPath('media/'), false);
    assert.equal(isSafeRelativeMediaPath('other/trip/a.jpg'), false);
    assert.equal(isSafeRelativeMediaPath('media/trip/a\u0000.jpg'), false);
  });

  it('classifies relative, idb, managed, and ephemeral blob URIs', () => {
    assert.equal(isRelativeMediaUri('media/t/p/a.jpg'), true);
    assert.equal(isRelativeMediaUri('idb://media/t/p/a.jpg'), false);
    assert.equal(isIdbMediaUri('idb://media/t/p/a.jpg'), true);
    assert.equal(isIdbMediaUri('media/t/p/a.jpg'), false);
    assert.equal(isManagedMediaUri('media/t/p/a.jpg'), true);
    assert.equal(isManagedMediaUri('idb://media/t/p/a.jpg'), true);
    assert.equal(isManagedMediaUri('blob:http://localhost/123'), false);
    assert.equal(isManagedMediaUri('file:///cache/IMG_1.jpg'), false);
    assert.equal(isManagedMediaUri(''), false);
    assert.equal(isEphemeralBlobUri('blob:https://andia.expo.app/abc'), true);
    assert.equal(isEphemeralBlobUri('  BLOB:http://localhost/abc'), true);
    assert.equal(isEphemeralBlobUri('idb://media/t/p/a.jpg'), false);
  });
});

describe('migrateLegacyAbsoluteMediaUri', () => {
  it('converts iOS Documents and Android files container URIs to relative paths', () => {
    const ios =
      'file:///var/mobile/Containers/Data/Application/OLD-UUID/Documents/media/trip-1/place-1/m-1.jpg';
    const android = 'file:///data/user/0/com.rodrinac.andia/files/media/trip-1/place-1/m-2.png';

    assert.equal(migrateLegacyAbsoluteMediaUri(ios), 'media/trip-1/place-1/m-1.jpg');
    assert.equal(migrateLegacyAbsoluteMediaUri(android), 'media/trip-1/place-1/m-2.png');
  });

  it('leaves already-migrated, external, data, blob, and unsafe URIs unchanged', () => {
    assert.equal(migrateLegacyAbsoluteMediaUri('media/t/p/a.jpg'), 'media/t/p/a.jpg');
    assert.equal(migrateLegacyAbsoluteMediaUri('idb://media/t/p/a.jpg'), 'idb://media/t/p/a.jpg');
    assert.equal(
      migrateLegacyAbsoluteMediaUri('file:///cache/IMG_1.jpg'),
      'file:///cache/IMG_1.jpg',
    );
    assert.equal(migrateLegacyAbsoluteMediaUri('file:///colosseum.jpg'), 'file:///colosseum.jpg');
    assert.equal(
      migrateLegacyAbsoluteMediaUri('data:image/png;base64,abc'),
      'data:image/png;base64,abc',
    );
    assert.equal(
      migrateLegacyAbsoluteMediaUri('blob:http://localhost/123'),
      'blob:http://localhost/123',
    );
    const traversal = 'file:///var/mobile/Containers/Data/Application/X/Documents/media/../secret';
    assert.equal(migrateLegacyAbsoluteMediaUri(traversal), traversal);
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

describe('persistMediaFiles', () => {
  it('persists each asset using relative paths and stores the adapter return URI', async () => {
    const adapter = createAdapter();
    const result = await persistMediaFiles({
      adapter,
      tripId: 'trip-rome',
      placePinId: 'place-colosseum',
      entries: [
        {
          item: createItem(),
          asset: {
            uri: 'file:///cache/IMG_0001.jpg',
            fileName: 'IMG_0001.jpg',
            mimeType: 'image/jpeg',
          },
        },
        {
          item: createItem({
            id: 'media-2',
            type: 'video',
            uri: 'file:///cache/clip.mov',
            sortOrder: 1,
          }),
          asset: {
            uri: 'file:///cache/clip.mov',
            fileName: 'clip.mov',
            mimeType: 'video/quicktime',
          },
        },
      ],
    });

    assert.deepEqual(result.failedIds, []);
    assert.equal(result.items[0].uri, 'media/trip-rome/place-colosseum/media-1.jpg');
    assert.equal(result.items[1].uri, 'media/trip-rome/place-colosseum/media-2.mov');
    assert.deepEqual(adapter.calls, [
      'save:file:///cache/IMG_0001.jpg->media/trip-rome/place-colosseum/media-1.jpg:image/jpeg',
      'save:file:///cache/clip.mov->media/trip-rome/place-colosseum/media-2.mov:video/quicktime',
    ]);
  });

  it('stores idb:// URIs returned by the web adapter', async () => {
    const adapter = createAdapter(buildIdbMediaUri);
    const result = await persistMediaFiles({
      adapter,
      tripId: 'trip-rome',
      placePinId: 'place-colosseum',
      entries: [
        {
          item: createItem({ uri: 'blob:http://localhost/abc' }),
          asset: { uri: 'blob:http://localhost/abc', fileName: 'shot.png', mimeType: 'image/png' },
        },
      ],
    });

    assert.deepEqual(result.failedIds, []);
    assert.equal(result.items[0].uri, 'idb://media/trip-rome/place-colosseum/media-1.png');
  });

  it('keeps the picker URI and reports the item when save fails', async () => {
    const adapter = createAdapter();
    adapter.failSaveFor = 'file:///cache/IMG_0001.jpg';

    const result = await persistMediaFiles({
      adapter,
      tripId: 'trip-rome',
      placePinId: 'place-colosseum',
      entries: [{ item: createItem(), asset: { uri: 'file:///cache/IMG_0001.jpg' } }],
    });

    assert.deepEqual(result.failedIds, ['media-1']);
    assert.equal(result.items[0].uri, 'file:///cache/IMG_0001.jpg');
  });

  it('returns an empty result for no entries', async () => {
    const adapter = createAdapter();
    const result = await persistMediaFiles({
      adapter,
      tripId: 'trip-rome',
      placePinId: 'place-colosseum',
      entries: [],
    });

    assert.deepEqual(result, { items: [], failedIds: [] });
    assert.deepEqual(adapter.calls, []);
  });
});

describe('removeStoredMediaFiles', () => {
  it('deletes only managed URIs, once each, and ignores failures', async () => {
    const adapter = createAdapter();
    const nativeManaged = 'media/trip-rome/place-colosseum/media-1.jpg';
    const webManaged = 'idb://media/trip-rome/place-colosseum/media-2.png';
    adapter.deleteMedia = async (uri) => {
      adapter.calls.push(`delete:${uri}`);
      throw new Error('locked');
    };

    await removeStoredMediaFiles(adapter, [
      nativeManaged,
      nativeManaged,
      webManaged,
      'blob:http://localhost/1',
      'file:///cache/temp.jpg',
    ]);

    assert.deepEqual(adapter.calls, [`delete:${nativeManaged}`, `delete:${webManaged}`]);
  });
});

describe('removeAllStoredMedia', () => {
  it('clears all managed media', async () => {
    const adapter = createAdapter();
    await removeAllStoredMedia(adapter);
    assert.deepEqual(adapter.calls, ['clearAll']);
  });
});

describe('getPersistenceFailureMessage', () => {
  it('explains the risk for one or many failed items', () => {
    assert.match(getPersistenceFailureMessage(1), /^1 item could not be saved/);
    assert.match(getPersistenceFailureMessage(3), /^3 items could not be saved/);
  });
});

describe('shared-media URI and usage helpers', () => {
  it('builds and parses shared-media:// URIs and formats storage usage', () => {
    const uri = buildSharedMediaUri('trip 1', 'media/2');
    assert.equal(uri, 'shared-media://trip_1/media_2');
    assert.equal(isSharedMediaUri(uri), true);
    assert.equal(isManagedMediaUri(uri), false);
    assert.deepEqual(parseSharedMediaUri(uri), { localTripId: 'trip_1', mediaId: 'media_2' });
    assert.equal(parseSharedMediaUri('idb://media/trip/file.jpg'), null);

    assert.equal(formatMediaStorageUsage(0), '0.0 of 200 MB');
    assert.equal(formatMediaStorageUsage(12.5 * 1024 * 1024), '12.5 of 200 MB');
  });
});
