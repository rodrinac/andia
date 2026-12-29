/// <reference types="node" />
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import type { MediaItem, PlacePin, Trip } from '@/types/trip';

import { createZipArchive, decodeDataUriBytes } from './export-package.ts';
import {
  buildEditorialCollageBands,
  buildGridCollageRows,
  buildInstagramCarouselExportPlan,
  finalizeCarouselExportManifest,
  formatCarouselGroupFolderName,
  formatCarouselSlideFileName,
  getRecommendedCollageLayout,
  INSTAGRAM_CAROUSEL_LIMIT,
  moveCarouselItemInStory,
  suggestInstagramCarouselGroups,
} from './instagram-carousel.ts';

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

describe('suggestInstagramCarouselGroups', () => {
  it('returns empty when trip is missing or no highlights are marked', () => {
    const trip = makeTrip();
    const places = [makePlace({ id: 'p-1', title: 'Colosseum' })];
    const media = [makeMedia({ id: 'm-1', placePinId: 'p-1', isHighlight: false })];

    assert.deepEqual(suggestInstagramCarouselGroups(undefined, places, media), []);
    assert.deepEqual(suggestInstagramCarouselGroups(trip, places, media), []);
  });

  it('groups highlights by day in chronological order while preserving curated storyOrder and isolating trips', () => {
    const trip = makeTrip();
    const places = [
      makePlace({
        id: 'p-pantheon',
        title: 'Pantheon',
        date: '2027-04-10',
        startTime: '15:00',
        sequenceOrder: 0,
      }),
      makePlace({
        id: 'p-colosseum',
        title: 'Colosseum',
        date: '2027-04-10',
        startTime: '09:00',
        sequenceOrder: 1,
      }),
      makePlace({
        id: 'p-vatican',
        title: 'Vatican Museums',
        city: 'Vatican City',
        date: '2027-04-12',
        startTime: '10:30',
        sequenceOrder: 0,
      }),
      makePlace({
        id: 'p-kyoto',
        tripId: 'trip-kyoto',
        title: 'Fushimi Inari',
        city: 'Kyoto',
        date: '2027-04-10',
      }),
    ];

    const media = [
      // Curated story order places Pantheon before Colosseum within Day 1.
      makeMedia({
        id: 'm-pan-1',
        placePinId: 'p-pantheon',
        isHighlight: true,
        storyOrder: 0,
        caption: 'Oculus beam',
      }),
      makeMedia({
        id: 'm-col-1',
        placePinId: 'p-colosseum',
        isHighlight: true,
        storyOrder: 2,
        caption: 'Morning arches',
      }),
      makeMedia({
        id: 'm-col-non-highlight',
        placePinId: 'p-colosseum',
        isHighlight: false,
        sortOrder: 1,
      }),
      makeMedia({
        id: 'm-vat-1',
        placePinId: 'p-vatican',
        isHighlight: true,
        storyOrder: 1,
        caption: 'Spiral stairs',
      }),
      makeMedia({
        id: 'm-kyoto-1',
        placePinId: 'p-kyoto',
        isHighlight: true,
        storyOrder: 0,
      }),
    ];

    const dayGroups = suggestInstagramCarouselGroups(trip, places, media, { groupBy: 'day' });
    assert.equal(dayGroups.length, 2);

    assert.equal(dayGroups[0]?.id, 'day-01-p1');
    assert.equal(dayGroups[0]?.folderName, '01-dia-01');
    assert.equal(dayGroups[0]?.title, 'Day 1 · Saturday, Apr 10');
    assert.equal(dayGroups[0]?.subtitle, 'Pantheon · Colosseum');
    assert.equal(dayGroups[0]?.partLabel, null);
    assert.deepEqual(
      dayGroups[0]?.items.map((entry) => entry.media.id),
      ['m-pan-1', 'm-col-1'],
    );

    assert.equal(dayGroups[1]?.id, 'day-03-p1');
    assert.equal(dayGroups[1]?.folderName, '02-dia-03');
    assert.equal(dayGroups[1]?.title, 'Day 3 · Monday, Apr 12');
    assert.deepEqual(
      dayGroups[1]?.items.map((entry) => entry.media.id),
      ['m-vat-1'],
    );

    // Grouping by place follows timeline stop order (09:00 Colosseum -> 15:00 Pantheon -> Day 3 Vatican).
    const placeGroups = suggestInstagramCarouselGroups(trip, places, media, { groupBy: 'place' });
    assert.deepEqual(
      placeGroups.map((group) => ({
        id: group.id,
        folderName: group.folderName,
        title: group.title,
        mediaIds: group.items.map((entry) => entry.media.id),
      })),
      [
        {
          id: 'place-p-colosseum-p1',
          folderName: '01-dia-01-colosseum',
          title: 'Colosseum',
          mediaIds: ['m-col-1'],
        },
        {
          id: 'place-p-pantheon-p1',
          folderName: '02-dia-01-pantheon',
          title: 'Pantheon',
          mediaIds: ['m-pan-1'],
        },
        {
          id: 'place-p-vatican-p1',
          folderName: '03-dia-03-vatican-museums',
          title: 'Vatican Museums',
          mediaIds: ['m-vat-1'],
        },
      ],
    );
  });

  it('splits days exceeding the 10-item Instagram carousel limit into ordered parts', () => {
    const trip = makeTrip();
    const places = [
      makePlace({ id: 'p-1', title: 'Colosseum', date: '2027-04-10', startTime: '09:00' }),
      makePlace({ id: 'p-2', title: 'Roman Forum', date: '2027-04-10', startTime: '11:00' }),
      makePlace({ id: 'p-3', title: 'Pantheon', date: '2027-04-10', startTime: '14:00' }),
      makePlace({ id: 'p-4', title: 'Trevi Fountain', date: '2027-04-10', startTime: '17:00' }),
      makePlace({ id: 'p-5', title: 'Vatican Museums', date: '2027-04-12', startTime: '10:00' }),
    ];

    const media: MediaItem[] = [];
    let storyOrder = 0;
    for (const placeId of ['p-1', 'p-2', 'p-3']) {
      for (let i = 0; i < 4; i += 1) {
        media.push(
          makeMedia({
            id: `${placeId}-m-${i + 1}`,
            placePinId: placeId,
            sortOrder: i,
            isHighlight: true,
            storyOrder,
          }),
        );
        storyOrder += 1;
      }
    }
    media.push(
      makeMedia({
        id: 'p-5-m-1',
        placePinId: 'p-5',
        sortOrder: 0,
        isHighlight: true,
        storyOrder,
      }),
    );

    const groups = suggestInstagramCarouselGroups(trip, places, media, { groupBy: 'day' });
    assert.equal(groups.length, 3);

    assert.equal(groups[0]?.items.length, INSTAGRAM_CAROUSEL_LIMIT);
    assert.equal(groups[0]?.folderName, '01-dia-01-parte-1');
    assert.equal(groups[0]?.partLabel, 'Part 1 of 2');

    assert.equal(groups[1]?.items.length, 2);
    assert.equal(groups[1]?.folderName, '02-dia-01-parte-2');
    assert.equal(groups[1]?.partLabel, 'Part 2 of 2');
    assert.deepEqual(
      groups[1]?.items.map((entry) => entry.media.id),
      ['p-3-m-3', 'p-3-m-4'],
    );

    assert.equal(groups[2]?.items.length, 1);
    assert.equal(groups[2]?.folderName, '03-dia-03');
    assert.equal(groups[2]?.partLabel, null);
  });

  it('excludes unavailable highlights from suggested carousel groups', () => {
    const trip = makeTrip();
    const places = [makePlace({ id: 'p-1', title: 'Colosseum', date: '2027-04-10' })];
    const media: MediaItem[] = [
      makeMedia({
        id: 'm-dead',
        placePinId: 'p-1',
        sortOrder: 0,
        isHighlight: true,
        storyOrder: 0,
        unavailable: true,
      }),
      makeMedia({
        id: 'm-ok',
        placePinId: 'p-1',
        sortOrder: 1,
        isHighlight: true,
        storyOrder: 1,
      }),
    ];

    const groups = suggestInstagramCarouselGroups(trip, places, media, { groupBy: 'day' });
    assert.equal(groups.length, 1);
    assert.deepEqual(
      groups[0]?.items.map((entry) => entry.media.id),
      ['m-ok'],
    );
  });
});

describe('moveCarouselItemInStory', () => {
  it('swaps adjacent group items inside the trip story order without moving other groups', () => {
    const allIds = ['d1-a', 'd2-x', 'd1-b', 'd2-y', 'd1-c'];
    const day1Ids = ['d1-a', 'd1-b', 'd1-c'];

    assert.deepEqual(moveCarouselItemInStory(allIds, day1Ids, 'd1-b', -1), [
      'd1-b',
      'd2-x',
      'd1-a',
      'd2-y',
      'd1-c',
    ]);
    assert.deepEqual(moveCarouselItemInStory(allIds, day1Ids, 'd1-b', 1), [
      'd1-a',
      'd2-x',
      'd1-c',
      'd2-y',
      'd1-b',
    ]);
    // At boundaries, sequence stays unchanged.
    assert.deepEqual(moveCarouselItemInStory(allIds, day1Ids, 'd1-a', -1), allIds);
    assert.deepEqual(moveCarouselItemInStory(allIds, day1Ids, 'd1-c', 1), allIds);
  });
});

describe('collage layout helpers', () => {
  it('covers every slide 0..N-1 in exact order for all valid carousel sizes (1..10)', () => {
    for (let count = 1; count <= INSTAGRAM_CAROUSEL_LIMIT; count += 1) {
      const expected = Array.from({ length: count }, (_, idx) => idx);

      const editorialIndices = buildEditorialCollageBands(count).flatMap((band) =>
        band.type === 'hero-split' ? [band.hero, ...band.side] : band.indices,
      );
      assert.deepEqual(editorialIndices, expected);

      const gridIndices = buildGridCollageRows(count).flat();
      assert.deepEqual(gridIndices, expected);
    }

    assert.equal(getRecommendedCollageLayout(1), 'carousel');
    assert.equal(getRecommendedCollageLayout(4), 'editorial');
    assert.equal(getRecommendedCollageLayout(8), 'grid');
  });

  it('formats zero-padded slide filenames and group folder names cleanly', () => {
    assert.equal(
      formatCarouselGroupFolderName({
        groupIndex: 1,
        groupBy: 'day',
        dayNumber: 2,
        partNumber: 1,
        partCount: 2,
      }),
      '01-dia-02-parte-1',
    );
    assert.equal(
      formatCarouselGroupFolderName({
        groupIndex: 3,
        groupBy: 'place',
        dayNumber: 1,
        placeTitle: 'Café Sant’Eustachio',
        partNumber: 1,
        partCount: 1,
      }),
      '03-dia-01-cafe-sant-eustachio',
    );
    assert.equal(
      formatCarouselSlideFileName({
        slideOrder: 10,
        placeTitle: 'Piazza Navona',
        extension: '.png',
      }),
      '10_piazza-navona.png',
    );
  });
});

describe('buildInstagramCarouselExportPlan and ZIP creation', () => {
  it('exports each group in its own ordered folder, supports single-group export, and packs a valid ZIP', () => {
    const trip = makeTrip();
    const places = [
      makePlace({ id: 'p-colosseum', title: 'Coliseu', date: '2027-04-10', startTime: '09:00' }),
      makePlace({ id: 'p-pantheon', title: 'Panteão', date: '2027-04-10', startTime: '15:00' }),
      makePlace({
        id: 'p-vatican',
        title: 'Museus do Vaticano',
        city: 'Vatican City',
        date: '2027-04-12',
        startTime: '10:00',
      }),
    ];
    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const media = [
      makeMedia({
        id: 'm-1',
        placePinId: 'p-colosseum',
        uri: tinyPng,
        caption: 'Arcos',
        isHighlight: true,
        storyOrder: 0,
      }),
      makeMedia({
        id: 'm-2',
        placePinId: 'p-pantheon',
        uri: tinyPng,
        caption: 'Óculo',
        isHighlight: true,
        storyOrder: 1,
      }),
      makeMedia({
        id: 'm-3',
        placePinId: 'p-vatican',
        uri: tinyPng,
        caption: 'Escada',
        isHighlight: true,
        storyOrder: 2,
      }),
    ];

    const groups = suggestInstagramCarouselGroups(trip, places, media, { groupBy: 'day' });

    // All groups plan
    const allPlan = buildInstagramCarouselExportPlan({
      trip,
      groups,
      groupBy: 'day',
      scope: 'all',
      layoutOverrides: { 'day-01-p1': 'grid' },
      exportedAt: '2027-04-15T18:00:00.000Z',
    });

    assert.equal(allPlan.zipFileName, 'roma-vaticano-2027-04-10-carousels-day.zip');
    assert.deepEqual(
      allPlan.files.map((file) => file.archivePath),
      [
        '01-dia-01/01_coliseu.png',
        '01-dia-01/02_panteao.png',
        '02-dia-03/01_museus-do-vaticano.png',
      ],
    );
    assert.equal(allPlan.manifest.totals.groups, 2);
    assert.equal(allPlan.manifest.totals.media, 3);
    assert.equal(allPlan.manifest.groups[0]?.collageLayout, 'grid');

    // Single carousel plan
    const singlePlan = buildInstagramCarouselExportPlan({
      trip,
      groups: [groups[0]!],
      groupBy: 'day',
      scope: 'single',
      exportedAt: '2027-04-15T18:00:00.000Z',
    });
    assert.equal(singlePlan.zipFileName, 'roma-vaticano-01-dia-01-carousel.zip');
    assert.equal(singlePlan.manifest.scope, 'single');
    assert.deepEqual(
      singlePlan.files.map((file) => file.archivePath),
      ['01-dia-01/01_coliseu.png', '01-dia-01/02_panteao.png'],
    );

    // Finalizing with a missing file updates totals and renumbers remaining slides.
    const finalized = finalizeCarouselExportManifest(allPlan.manifest, [
      {
        mediaId: 'm-1',
        expectedPath: '01-dia-01/01_coliseu.png',
        reason: 'HTTP 404',
      },
    ]);
    assert.equal(finalized.totals.media, 2);
    assert.equal(finalized.totals.missingFiles, 1);
    assert.equal(finalized.groups[0]?.items.length, 1);
    assert.equal(finalized.groups[0]?.items[0]?.slideOrder, 1);

    // Pack allPlan into a real PKZIP archive and verify with python3 zipfile.
    const zipBytes = createZipArchive([
      {
        path: 'manifest.json',
        data: new TextEncoder().encode(JSON.stringify(allPlan.manifest, null, 2)),
        modifiedAt: new Date('2027-04-15T18:00:00.000Z'),
      },
      ...allPlan.files.map((file) => ({
        path: file.archivePath,
        data: decodeDataUriBytes(file.sourceUri),
        modifiedAt: new Date('2027-04-15T18:00:00.000Z'),
      })),
    ]);

    const tempDir = mkdtempSync(join(tmpdir(), 'andia-carousel-zip-'));
    try {
      const zipPath = join(tempDir, allPlan.zipFileName);
      writeFileSync(zipPath, zipBytes);

      const inspected = JSON.parse(
        execFileSync(
          'python3',
          [
            '-c',
            [
              'import json, sys, zipfile',
              'with zipfile.ZipFile(sys.argv[1], "r") as zf:',
              '    assert zf.testzip() is None',
              '    names = zf.namelist()',
              '    manifest = json.loads(zf.read("manifest.json").decode("utf-8"))',
              'print(json.dumps({"names": names, "manifest": manifest}))',
            ].join('\n'),
            zipPath,
          ],
          { encoding: 'utf-8' },
        ),
      ) as {
        names: string[];
        manifest: {
          kind: string;
          carouselLimit: number;
          totals: { groups: number; media: number };
        };
      };

      assert.deepEqual(inspected.names, [
        'manifest.json',
        '01-dia-01/01_coliseu.png',
        '01-dia-01/02_panteao.png',
        '02-dia-03/01_museus-do-vaticano.png',
      ]);
      assert.equal(inspected.manifest.kind, 'instagram-carousels');
      assert.equal(inspected.manifest.carouselLimit, 10);
      assert.deepEqual(inspected.manifest.totals, { groups: 2, media: 3, missingFiles: 0 });
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
