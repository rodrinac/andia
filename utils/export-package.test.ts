/// <reference types="node" />
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import type { MediaItem, PlacePin, Trip } from '@/types/trip';

import {
  buildStructuredExportPlan,
  computeCrc32,
  createZipArchive,
  decodeDataUriBytes,
  finalizeExportManifest,
  formatDayFolderName,
  formatExportMediaFileName,
  formatPlaceFolderName,
  inferMediaExtensionFromUri,
  slugifyExportSegment,
} from './export-package.ts';

function makeTrip(overrides: Partial<Trip> = {}): Trip {
  return {
    id: 'trip-rome',
    title: 'Roma & Vaticano',
    emoji: '🏛️',
    startDate: '2027-04-10',
    endDate: '2027-04-12',
    destinations: ['Rome', 'Vatican City'],
    ...overrides,
  };
}

function makePlace(overrides: Partial<PlacePin> & Pick<PlacePin, 'id'>): PlacePin {
  return {
    tripId: 'trip-rome',
    title: overrides.id,
    city: 'Rome',
    category: 'attraction',
    date: '2027-04-10',
    sequenceOrder: 0,
    status: 'visited',
    ...overrides,
  };
}

function makeMedia(
  overrides: Partial<MediaItem> & Pick<MediaItem, 'id' | 'placePinId'>,
): MediaItem {
  return {
    type: 'photo',
    uri: `file:///${overrides.id}.jpg`,
    createdAt: '2027-04-10T09:15:00Z',
    sortOrder: 0,
    ...overrides,
  };
}

describe('slugifyExportSegment and folder/file naming', () => {
  it('normalizes diacritics and punctuation into ASCII slugs with fallback', () => {
    assert.equal(slugifyExportSegment('Café de Flore!', 'lugar'), 'cafe-de-flore');
    assert.equal(slugifyExportSegment('⛩️ 🏛️', 'lugar'), 'lugar');
    assert.equal(formatDayFolderName(1), '01-dia');
    assert.equal(formatDayFolderName(12), '12-dia');
    assert.equal(formatPlaceFolderName(2, 'Piazza Navona'), '02-piazza-navona');
  });

  it('infers extensions from data URIs, file paths, and media types', () => {
    assert.equal(inferMediaExtensionFromUri('data:image/png;base64,AAAA', 'photo'), '.png');
    assert.equal(inferMediaExtensionFromUri('data:video/webm;base64,AAAA', 'video'), '.webm');
    assert.equal(
      inferMediaExtensionFromUri('file:///docs/media/m1.HEIC?cache=1', 'photo'),
      '.heic',
    );
    assert.equal(inferMediaExtensionFromUri('https://example.com/clip.MOV', 'video'), '.mov');
    assert.equal(inferMediaExtensionFromUri('blob:https://andia.local/1234', 'photo'), '.jpg');
    assert.equal(inferMediaExtensionFromUri('blob:https://andia.local/5678', 'video'), '.mp4');
  });

  it('generates zero-padded filenames that sort lexicographically in Google Photos', () => {
    const names = [
      formatExportMediaFileName({
        globalOrder: 1,
        dayNumber: 1,
        placeIndex: 1,
        itemIndex: 1,
        placeTitle: 'Coliseu',
        extension: '.jpg',
      }),
      formatExportMediaFileName({
        globalOrder: 2,
        dayNumber: 1,
        placeIndex: 1,
        itemIndex: 2,
        placeTitle: 'Coliseu',
        extension: '.mp4',
      }),
      formatExportMediaFileName({
        globalOrder: 10,
        dayNumber: 3,
        placeIndex: 2,
        itemIndex: 1,
        placeTitle: 'Museus do Vaticano',
        extension: '.png',
      }),
    ];

    assert.deepEqual(names, [
      '0001_01-01-001_coliseu.jpg',
      '0002_01-01-002_coliseu.mp4',
      '0010_03-02-001_museus-do-vaticano.png',
    ]);
    assert.deepEqual([...names].reverse().sort(), names);
  });
});

describe('buildStructuredExportPlan', () => {
  it('builds NN-dia/NN-lugar paths, preserves timeline/gallery order, and populates manifest.json metadata', () => {
    const trip = makeTrip();
    const places: PlacePin[] = [
      // Out-of-order storage: 15:00 Pantheon stored before 09:00 Colosseum.
      makePlace({
        id: 'p-pantheon',
        title: 'Panteão',
        date: '2027-04-10',
        startTime: '15:00',
        sequenceOrder: 0,
      }),
      makePlace({
        id: 'p-colosseum',
        title: 'Coliseu',
        date: '2027-04-10',
        startTime: '09:00',
        sequenceOrder: 1,
        notes: 'Buy skip-the-line ticket',
      }),
      // Stop without media stays documented in manifest stops with folder: null, without shifting NN-lugar numbering.
      makePlace({
        id: 'p-trevi',
        title: 'Fontana di Trevi',
        date: '2027-04-10',
        startTime: '12:00',
        sequenceOrder: 2,
      }),
      makePlace({
        id: 'p-vatican',
        title: 'Museus do Vaticano',
        city: 'Vatican City',
        date: '2027-04-12',
        startTime: '10:30',
        sequenceOrder: 0,
      }),
      // Other trip stop must be ignored.
      makePlace({
        id: 'p-kyoto',
        tripId: 'trip-kyoto',
        title: 'Fushimi Inari',
        date: '2027-04-10',
      }),
    ];

    const media: MediaItem[] = [
      makeMedia({
        id: 'm-col-2',
        placePinId: 'p-colosseum',
        type: 'video',
        uri: 'file:///arena.mp4',
        caption: 'Arena tour',
        sortOrder: 1,
      }),
      makeMedia({
        id: 'm-col-1',
        placePinId: 'p-colosseum',
        type: 'photo',
        uri: 'data:image/png;base64,iVBORw0KGgo=',
        caption: 'Arcos pela manhã',
        sortOrder: 0,
        isHighlight: true,
        storyOrder: 1,
      }),
      makeMedia({
        id: 'm-pan-1',
        placePinId: 'p-pantheon',
        type: 'photo',
        uri: 'file:///oculus.jpg',
        caption: 'Óculo',
        sortOrder: 0,
      }),
      makeMedia({
        id: 'm-vat-1',
        placePinId: 'p-vatican',
        type: 'photo',
        uri: 'file:///stairs.webp',
        caption: 'Escada helicoidal',
        sortOrder: 0,
        isHighlight: true,
        storyOrder: 0,
      }),
      makeMedia({
        id: 'm-kyo-1',
        placePinId: 'p-kyoto',
        type: 'photo',
        uri: 'file:///kyoto.jpg',
        sortOrder: 0,
      }),
    ];

    const plan = buildStructuredExportPlan({
      trip,
      places,
      media,
      exportedAt: '2027-04-15T18:00:00.000Z',
    });

    assert.equal(plan.packageName, 'roma-vaticano-2027-04-10-album');
    assert.equal(plan.zipFileName, 'roma-vaticano-2027-04-10-album.zip');

    assert.deepEqual(
      plan.files.map((file) => file.archivePath),
      [
        '01-dia/01-coliseu/0001_01-01-001_coliseu.png',
        '01-dia/01-coliseu/0002_01-01-002_coliseu.mp4',
        '01-dia/02-panteao/0003_01-02-001_panteao.jpg',
        '03-dia/01-museus-do-vaticano/0004_03-01-001_museus-do-vaticano.webp',
      ],
    );

    // Flattened filenames still sort in exact itinerary + gallery order for Google Photos import.
    const flatFileNames = plan.files.map((file) => file.fileName);
    assert.deepEqual([...flatFileNames].reverse().sort(), flatFileNames);

    assert.equal(plan.manifest.exportedAt, '2027-04-15T18:00:00.000Z');
    assert.deepEqual(plan.manifest.totals, {
      daysWithMedia: 2,
      stops: 4,
      stopsWithMedia: 3,
      media: 4,
      highlights: 2,
      missingFiles: 0,
    });

    // Curated story sequence is recorded in storyOrder (Vatican #1, Colosseum #2).
    assert.deepEqual(
      plan.manifest.storyHighlights.map((h) => ({
        storyOrder: h.storyOrder,
        mediaId: h.mediaId,
        path: h.path,
      })),
      [
        {
          storyOrder: 1,
          mediaId: 'm-vat-1',
          path: '03-dia/01-museus-do-vaticano/0004_03-01-001_museus-do-vaticano.webp',
        },
        {
          storyOrder: 2,
          mediaId: 'm-col-1',
          path: '01-dia/01-coliseu/0001_01-01-001_coliseu.png',
        },
      ],
    );

    // Finalizing with a missing file updates counts and records missingFiles.
    const updated = finalizeExportManifest(plan.manifest, [
      {
        mediaId: 'm-pan-1',
        expectedPath: '01-dia/02-panteao/0003_01-02-001_panteao.jpg',
        reason: 'HTTP 404',
      },
    ]);
    assert.equal(updated.totals.media, 3);
    assert.equal(updated.totals.stopsWithMedia, 2);
    assert.equal(updated.totals.missingFiles, 1);
    assert.equal(updated.missingFiles[0]?.mediaId, 'm-pan-1');
  });
});

describe('createZipArchive and decodeDataUriBytes', () => {
  it('computes standard CRC32 and produces a valid PKZIP archive readable by python3 zipfile', () => {
    const hello = new TextEncoder().encode('123456789');
    assert.equal(computeCrc32(hello), 0xcbf43926);

    const pngBytes = decodeDataUriBytes(
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    );
    assert.equal(pngBytes[0], 0x89);
    assert.equal(pngBytes[1], 0x50); // 'P'
    assert.equal(pngBytes[2], 0x4e); // 'N'
    assert.equal(pngBytes[3], 0x47); // 'G'

    const manifestText = JSON.stringify({ trip: 'Roma', ok: true }, null, 2);
    const archiveBytes = createZipArchive([
      {
        path: 'manifest.json',
        data: new TextEncoder().encode(manifestText),
        modifiedAt: new Date('2027-04-10T09:10:00Z'),
      },
      {
        path: '01-dia/01-coliseu/0001_01-01-001_coliseu.png',
        data: pngBytes,
        modifiedAt: new Date('2027-04-10T09:10:00Z'),
      },
    ]);

    const tempDir = mkdtempSync(join(tmpdir(), 'andia-zip-test-'));
    try {
      const zipPath = join(tempDir, 'export.zip');
      writeFileSync(zipPath, archiveBytes);

      const output = execFileSync(
        'python3',
        [
          '-c',
          [
            'import json, sys, zipfile',
            'with zipfile.ZipFile(sys.argv[1], "r") as zf:',
            '    assert zf.testzip() is None',
            '    names = zf.namelist()',
            '    manifest = json.loads(zf.read("manifest.json").decode("utf-8"))',
            '    img_len = len(zf.read("01-dia/01-coliseu/0001_01-01-001_coliseu.png"))',
            'print(json.dumps({"names": names, "manifest": manifest, "imgLen": img_len}))',
          ].join('\n'),
          zipPath,
        ],
        { encoding: 'utf-8' },
      );

      const parsed = JSON.parse(output.trim()) as {
        names: string[];
        manifest: { trip: string; ok: boolean };
        imgLen: number;
      };
      assert.deepEqual(parsed.names, [
        'manifest.json',
        '01-dia/01-coliseu/0001_01-01-001_coliseu.png',
      ]);
      assert.deepEqual(parsed.manifest, { trip: 'Roma', ok: true });
      assert.equal(parsed.imgLen, readFileSync(zipPath).length > 0 ? pngBytes.length : -1);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe('managed relative and idb media URIs', () => {
  it('infers extensions and plans exports for relative native and web idb URIs', () => {
    assert.equal(inferMediaExtensionFromUri('media/trip-1/place-1/a.heic', 'photo'), '.heic');
    assert.equal(inferMediaExtensionFromUri('idb://media/trip-1/place-1/b.png', 'photo'), '.png');
    assert.equal(inferMediaExtensionFromUri('idb://media/trip-1/place-1/c.webm', 'video'), '.webm');

    const plan = buildStructuredExportPlan({
      trip: makeTrip(),
      places: [makePlace({ id: 'p-1', title: 'Colosseum' })],
      media: [
        makeMedia({
          id: 'm-1',
          placePinId: 'p-1',
          uri: 'media/trip-rome/p-1/m-1.jpg',
          sortOrder: 0,
        }),
        makeMedia({
          id: 'm-2',
          placePinId: 'p-1',
          uri: 'idb://media/trip-rome/p-1/m-2.png',
          sortOrder: 1,
        }),
      ],
      exportedAt: '2027-04-15T18:00:00.000Z',
    });

    assert.deepEqual(
      plan.files.map((file) => [file.sourceUri, file.extension]),
      [
        ['media/trip-rome/p-1/m-1.jpg', '.jpg'],
        ['idb://media/trip-rome/p-1/m-2.png', '.png'],
      ],
    );
  });

  it('excludes unavailable media from export files, manifest totals, and highlights', () => {
    const plan = buildStructuredExportPlan({
      trip: makeTrip(),
      places: [
        makePlace({ id: 'p-1', title: 'Colosseum', date: '2027-04-10' }),
        makePlace({ id: 'p-2', title: 'Pantheon', date: '2027-04-11' }),
      ],
      media: [
        makeMedia({
          id: 'm-live',
          placePinId: 'p-1',
          uri: 'idb://media/trip-rome/p-1/m-live.png',
          sortOrder: 0,
          isHighlight: true,
          storyOrder: 0,
        }),
        makeMedia({
          id: 'm-dead',
          placePinId: 'p-2',
          uri: 'blob:http://localhost/dead',
          sortOrder: 0,
          isHighlight: true,
          storyOrder: 1,
          unavailable: true,
        }),
      ],
      exportedAt: '2027-04-15T18:00:00.000Z',
    });

    assert.equal(plan.skippedUnavailableCount, 1);
    assert.deepEqual(
      plan.files.map((file) => file.mediaId),
      ['m-live'],
    );
    assert.equal(plan.manifest.totals.daysWithMedia, 1);
    assert.equal(plan.manifest.totals.stopsWithMedia, 1);
    assert.equal(plan.manifest.totals.media, 1);
    assert.equal(plan.manifest.totals.highlights, 1);
    assert.equal(plan.manifest.days[1]?.folder, null);
    assert.equal(plan.manifest.days[1]?.mediaCount, 0);
  });
});
