import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';

const STORAGE_KEY = 'andia_trip_data';

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test.use({ timezoneId: 'Europe/Rome' });

async function seedStorage(page: Page, payload: unknown) {
  await page.addInitScript(
    ({ key, data }) => {
      if (!window.localStorage.getItem(key)) {
        window.localStorage.setItem(key, JSON.stringify(data));
      }
    },
    { key: STORAGE_KEY, data: payload },
  );
}

test('shows useful empty state when trip has no media and navigates to Timeline', async ({
  page,
}) => {
  test.setTimeout(90_000);
  await seedStorage(page, {
    schemaVersion: 2,
    trips: [
      {
        id: 'trip-rome',
        title: 'Rome',
        emoji: '🏛️',
        startDate: '2027-04-10',
        endDate: '2027-04-11',
        destinations: ['Rome'],
      },
    ],
    activeTripId: 'trip-rome',
    places: [
      {
        id: 'place-colosseum',
        tripId: 'trip-rome',
        title: 'Colosseum',
        city: 'Rome',
        category: 'attraction',
        date: '2027-04-10',
        sequenceOrder: 0,
        status: 'planned',
      },
    ],
    media: [],
  });

  await page.goto('/album');

  const album = page.getByTestId('album-screen');
  await expect(album).toBeVisible({ timeout: 60_000 });
  await expect(album.getByTestId('album-trip-title')).toHaveText('Rome');
  await expect(album.getByTestId('album-export-package')).toHaveCount(0);
  await expect(album.getByTestId('album-empty-state')).toBeVisible();
  await expect(album.getByTestId('album-empty-state')).toContainText('No memories yet');
  await expect(album.getByTestId('album-empty-state')).toContainText('Timeline');

  await album.getByTestId('album-go-timeline').click();
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByTestId('timeline-place-title').filter({ hasText: 'Colosseum' }),
  ).toBeVisible();
});

test('groups media by day and stop in timeline order and isolates albums per trip', async ({
  page,
}) => {
  await seedStorage(page, {
    schemaVersion: 2,
    trips: [
      {
        id: 'trip-rome',
        title: 'Rome',
        emoji: '🏛️',
        startDate: '2027-04-10',
        endDate: '2027-04-12',
        destinations: ['Rome'],
      },
      {
        id: 'trip-kyoto',
        title: 'Kyoto',
        emoji: '⛩️',
        startDate: '2027-05-01',
        endDate: '2027-05-01',
        destinations: ['Kyoto'],
      },
    ],
    activeTripId: 'trip-rome',
    places: [
      // Stored out of timeline order to assert album sorts by timeline order (09:00 before 15:00).
      {
        id: 'rome-pantheon',
        tripId: 'trip-rome',
        title: 'Pantheon',
        city: 'Rome',
        category: 'attraction',
        date: '2027-04-10',
        startTime: '15:00',
        sequenceOrder: 0,
        status: 'visited',
      },
      {
        id: 'rome-colosseum',
        tripId: 'trip-rome',
        title: 'Colosseum',
        city: 'Rome',
        category: 'attraction',
        date: '2027-04-10',
        startTime: '09:00',
        sequenceOrder: 1,
        status: 'visited',
      },
      // Stop without media should not render in the album.
      {
        id: 'rome-trevi',
        tripId: 'trip-rome',
        title: 'Trevi Fountain',
        city: 'Rome',
        category: 'photo-spot',
        date: '2027-04-11',
        sequenceOrder: 0,
        status: 'planned',
      },
      {
        id: 'rome-vatican',
        tripId: 'trip-rome',
        title: 'Vatican Museums',
        city: 'Rome',
        category: 'attraction',
        date: '2027-04-12',
        sequenceOrder: 0,
        status: 'planned',
      },
      {
        id: 'kyoto-fushimi',
        tripId: 'trip-kyoto',
        title: 'Fushimi Inari',
        city: 'Kyoto',
        category: 'photo-spot',
        date: '2027-05-01',
        sequenceOrder: 0,
        status: 'visited',
      },
    ],
    media: [
      // Stored out of sortOrder to assert media order follows sortOrder ascending.
      {
        id: 'm-col-2',
        placePinId: 'rome-colosseum',
        type: 'video',
        uri: 'https://example.com/arena.mp4',
        createdAt: '2027-04-10T09:20:00Z',
        caption: 'Arena walkthrough',
        sortOrder: 1,
      },
      {
        id: 'm-col-1',
        placePinId: 'rome-colosseum',
        type: 'photo',
        uri: TINY_PNG,
        createdAt: '2027-04-10T09:10:00Z',
        caption: 'Morning light',
        sortOrder: 0,
      },
      {
        id: 'm-pan-1',
        placePinId: 'rome-pantheon',
        type: 'photo',
        uri: TINY_PNG,
        createdAt: '2027-04-10T15:10:00Z',
        caption: 'Oculus',
        sortOrder: 0,
      },
      {
        id: 'm-vat-1',
        placePinId: 'rome-vatican',
        type: 'photo',
        uri: TINY_PNG,
        createdAt: '2027-04-12T11:00:00Z',
        sortOrder: 0,
      },
      {
        id: 'm-kyo-1',
        placePinId: 'kyoto-fushimi',
        type: 'photo',
        uri: TINY_PNG,
        createdAt: '2027-05-01T08:00:00Z',
        caption: 'Red torii gates',
        sortOrder: 0,
      },
    ],
  });

  await page.goto('/album');

  const album = page.getByTestId('album-screen');
  await expect(album.getByTestId('album-trip-title')).toHaveText('Rome');
  await expect(album.getByTestId('album-trip-meta')).toHaveText('4 memories · 3 stops');

  // Day 2 has no media, so Day 1 and Day 3 appear with accurate trip day numbers.
  await expect(album.getByTestId('album-day-1')).toBeVisible();
  await expect(album.getByTestId('album-day-2')).toHaveCount(0);
  await expect(album.getByTestId('album-day-3')).toBeVisible();
  await expect(album.getByTestId('album-place-rome-trevi')).toHaveCount(0);
  await expect(album.getByTestId('album-place-kyoto-fushimi')).toHaveCount(0);

  // Within Day 1, Colosseum (09:00) renders before Pantheon (15:00).
  const day1Places = await album
    .getByTestId('album-day-1')
    .getByTestId('album-place-title')
    .allTextContents();
  expect(day1Places).toEqual(['Colosseum', 'Pantheon']);

  // Within Colosseum, sortOrder 0 (photo + caption) precedes sortOrder 1 (video + caption).
  await expect(album.getByTestId('album-photo-image-rome-colosseum-0')).toBeVisible();
  await expect(album.getByTestId('album-media-caption-rome-colosseum-0')).toHaveText(
    'Morning light',
  );
  await expect(album.getByTestId('album-video-badge-rome-colosseum-1')).toContainText('Video');
  await expect(album.getByTestId('album-media-caption-rome-colosseum-1')).toHaveText(
    'Arena walkthrough',
  );

  // Tapping a media item opens the full-screen viewer with its caption.
  await album.getByTestId('album-media-item-rome-colosseum-0').click();
  await expect(page.getByTestId('media-viewer')).toBeVisible();
  await expect(page.getByTestId('media-viewer-counter')).toHaveText('1 / 2');
  await expect(page.getByTestId('media-viewer-caption')).toHaveValue('Morning light');
  await page.getByTestId('media-viewer-close').click();
  await expect(page.getByTestId('media-viewer')).toHaveCount(0);

  // Switching trip shows Kyoto's own isolated album.
  await album.getByTestId('album-switch-trip').click();
  await expect(album.getByTestId('album-trip-switcher')).toBeVisible();
  await album.getByTestId('album-trip-option-trip-kyoto').click();

  await expect(album.getByTestId('album-trip-title')).toHaveText('Kyoto');
  await expect(album.getByTestId('album-trip-meta')).toHaveText('1 memory · 1 stop');
  await expect(album.getByTestId('album-place-kyoto-fushimi')).toBeVisible();
  await expect(album.getByTestId('album-media-caption-kyoto-fushimi-0')).toHaveText(
    'Red torii gates',
  );
  await expect(album.getByTestId('album-place-rome-colosseum')).toHaveCount(0);

  // Tapping the stop header navigates to that stop's detail page.
  await album.getByTestId('album-place-link-kyoto-fushimi').click();
  await expect(page.getByTestId('place-screen')).toBeVisible();
  await expect(page.getByTestId('place-screen')).toContainText('Fushimi Inari');
});

test('curates highlights per stop, filters to highlights, and persists reordered story without altering itinerary', async ({
  page,
}) => {
  await seedStorage(page, {
    schemaVersion: 2,
    trips: [
      {
        id: 'trip-rome',
        title: 'Rome',
        emoji: '🏛️',
        startDate: '2027-04-10',
        endDate: '2027-04-12',
        destinations: ['Rome'],
      },
    ],
    activeTripId: 'trip-rome',
    places: [
      {
        id: 'rome-colosseum',
        tripId: 'trip-rome',
        title: 'Colosseum',
        city: 'Rome',
        category: 'attraction',
        date: '2027-04-10',
        startTime: '09:00',
        sequenceOrder: 0,
        status: 'visited',
      },
      {
        id: 'rome-vatican',
        tripId: 'trip-rome',
        title: 'Vatican Museums',
        city: 'Rome',
        category: 'attraction',
        date: '2027-04-12',
        startTime: '11:00',
        sequenceOrder: 0,
        status: 'visited',
      },
    ],
    media: [
      {
        id: 'm-col-1',
        placePinId: 'rome-colosseum',
        type: 'photo',
        uri: TINY_PNG,
        createdAt: '2027-04-10T09:10:00Z',
        caption: 'Morning arches',
        sortOrder: 0,
      },
      {
        id: 'm-col-2',
        placePinId: 'rome-colosseum',
        type: 'photo',
        uri: TINY_PNG,
        createdAt: '2027-04-10T09:20:00Z',
        caption: 'Arena floor',
        sortOrder: 1,
      },
      {
        id: 'm-vat-1',
        placePinId: 'rome-vatican',
        type: 'photo',
        uri: TINY_PNG,
        createdAt: '2027-04-12T11:15:00Z',
        caption: 'Spiral staircase',
        sortOrder: 0,
      },
    ],
  });

  // 1. Mark m-col-1 as a highlight directly on the Colosseum stop page.
  await page.goto('/place/rome-colosseum');
  await expect(page.getByTestId('place-screen')).toBeVisible({ timeout: 20_000 });
  const colHighlightBtn = page.getByTestId('media-highlight-toggle-0');
  await expect(colHighlightBtn).toHaveAttribute('aria-label', 'Mark as highlight');
  await colHighlightBtn.click();
  await expect(colHighlightBtn).toHaveAttribute('aria-label', 'Remove from highlights');

  // 2. Open Album -> Highlights shows only the 1 highlight, All shows all 3.
  await page.goto('/album');
  const album = page.getByTestId('album-screen');
  await expect(album.getByTestId('album-filter-all')).toContainText('All (3)');
  await expect(album.getByTestId('album-filter-highlights')).toContainText('Highlights (1)');

  // Also mark Vatican's photo from the Album All view.
  await album.getByTestId('album-media-highlight-rome-vatican-0').click();
  await expect(album.getByTestId('album-filter-highlights')).toContainText('Highlights (2)');

  // Switch to Highlights mode: only the 2 highlighted items appear (m-col-2 is excluded).
  await album.getByTestId('album-filter-highlights').click();
  await expect(album.getByTestId('album-story-list')).toBeVisible();
  await expect(album.getByTestId('album-story-card-0')).toBeVisible();
  await expect(album.getByTestId('album-story-card-1')).toBeVisible();
  await expect(album.getByTestId('album-story-card-2')).toHaveCount(0);

  await expect(album.getByTestId('album-story-place-0')).toContainText('Day 1 · Colosseum');
  await expect(album.getByTestId('album-story-caption-0')).toHaveText('Morning arches');
  await expect(album.getByTestId('album-story-place-1')).toContainText('Day 3 · Vatican Museums');
  await expect(album.getByTestId('album-story-caption-1')).toHaveText('Spiral staircase');

  // 3. Reorder the story sequence: move Day 3 Vatican earlier before Day 1 Colosseum.
  await album.getByTestId('album-story-move-earlier-1').click();
  await expect(album.getByTestId('album-story-place-0')).toContainText('Day 3 · Vatican Museums');
  await expect(album.getByTestId('album-story-caption-0')).toHaveText('Spiral staircase');
  await expect(album.getByTestId('album-story-place-1')).toContainText('Day 1 · Colosseum');
  await expect(album.getByTestId('album-story-caption-1')).toHaveText('Morning arches');

  // 4. Reload and verify the curated story sequence persists.
  await page.reload();
  await expect(page.getByTestId('album-screen')).toBeVisible();
  await page.getByTestId('album-filter-highlights').click();
  await expect(page.getByTestId('album-story-place-0')).toContainText('Day 3 · Vatican Museums');
  await expect(page.getByTestId('album-story-place-1')).toContainText('Day 1 · Colosseum');

  // Opening the viewer from Highlights uses story order and supports highlight curation.
  await page.getByTestId('album-story-media-0').click();
  const viewer = page.getByTestId('media-viewer');
  await expect(viewer).toBeVisible();
  await expect(viewer.getByTestId('media-viewer-counter')).toHaveText('1 / 2');
  await expect(viewer.getByTestId('media-viewer-caption')).toHaveValue('Spiral staircase');
  await expect(viewer.getByTestId('media-viewer-highlight')).toHaveAttribute(
    'aria-label',
    'Remove from highlights',
  );
  await viewer.getByTestId('media-viewer-close').click();
  await expect(viewer).toHaveCount(0);

  // 5. All view and Timeline itinerary order remain untouched (Day 1 before Day 3).
  await page.getByTestId('album-filter-all').click();
  await expect(page.locator('[data-testid^="album-day-header-"]')).toHaveCount(2);
  const daySections = await page.locator('[data-testid^="album-day-header-"]').allTextContents();
  expect(daySections[0]).toContain('Day 1');
  expect(daySections[1]).toContain('Day 3');

  await page.getByRole('tab', { name: 'Timeline' }).click();
  await expect(page.getByTestId('timeline-place-title')).toHaveText([
    'Colosseum',
    'Vatican Museums',
  ]);
});

test('exports a structured .zip package with NN-dia/NN-lugar ordered files and manifest.json', async ({
  page,
}) => {
  await seedStorage(page, {
    schemaVersion: 2,
    trips: [
      {
        id: 'trip-rome',
        title: 'Roma & Vaticano',
        emoji: '🏛️',
        startDate: '2027-04-10',
        endDate: '2027-04-12',
        destinations: ['Rome', 'Vatican City'],
      },
    ],
    activeTripId: 'trip-rome',
    places: [
      {
        id: 'rome-pantheon',
        tripId: 'trip-rome',
        title: 'Pantheon',
        city: 'Rome',
        category: 'attraction',
        date: '2027-04-10',
        startTime: '15:00',
        sequenceOrder: 0,
        status: 'visited',
      },
      {
        id: 'rome-colosseum',
        tripId: 'trip-rome',
        title: 'Colosseum',
        city: 'Rome',
        category: 'attraction',
        date: '2027-04-10',
        startTime: '09:00',
        sequenceOrder: 1,
        status: 'visited',
      },
      {
        id: 'rome-vatican',
        tripId: 'trip-rome',
        title: 'Vatican Museums',
        city: 'Vatican City',
        category: 'attraction',
        date: '2027-04-12',
        startTime: '10:30',
        sequenceOrder: 0,
        status: 'visited',
      },
    ],
    media: [
      {
        id: 'm-col-2',
        placePinId: 'rome-colosseum',
        type: 'photo',
        uri: TINY_PNG,
        createdAt: '2027-04-10T09:20:00Z',
        caption: 'Arena floor',
        sortOrder: 1,
      },
      {
        id: 'm-col-1',
        placePinId: 'rome-colosseum',
        type: 'photo',
        uri: TINY_PNG,
        createdAt: '2027-04-10T09:10:00Z',
        caption: 'Morning arches',
        sortOrder: 0,
        isHighlight: true,
        storyOrder: 1,
      },
      {
        id: 'm-pan-1',
        placePinId: 'rome-pantheon',
        type: 'photo',
        uri: TINY_PNG,
        createdAt: '2027-04-10T15:10:00Z',
        caption: 'Oculus beam',
        sortOrder: 0,
      },
      {
        id: 'm-vat-1',
        placePinId: 'rome-vatican',
        type: 'photo',
        uri: TINY_PNG,
        createdAt: '2027-04-12T11:00:00Z',
        caption: 'Spiral staircase',
        sortOrder: 0,
        isHighlight: true,
        storyOrder: 0,
      },
    ],
  });

  await page.goto('/album');
  const album = page.getByTestId('album-screen');
  await expect(album).toBeVisible({ timeout: 60_000 });
  await expect(album.getByTestId('album-export-package')).toBeVisible();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    album.getByTestId('album-export-package').click(),
  ]);

  expect(download.suggestedFilename()).toBe('roma-vaticano-2027-04-10-album.zip');
  await expect(album.getByTestId('album-export-banner')).toBeVisible();
  await expect(album.getByTestId('album-export-banner-text')).toContainText(
    'roma-vaticano-2027-04-10-album.zip (4 items + manifest.json)',
  );

  const zipPath = await download.path();
  expect(zipPath).toBeTruthy();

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
        zipPath!,
      ],
      { encoding: 'utf-8' },
    ),
  ) as {
    names: string[];
    manifest: {
      trip: { title: string; startDate: string; endDate: string };
      totals: { media: number; stopsWithMedia: number; highlights: number };
      storyHighlights: Array<{ storyOrder: number; mediaId: string; path: string }>;
    };
  };

  expect(inspected.names).toEqual([
    'manifest.json',
    '01-dia/01-colosseum/0001_01-01-001_colosseum.png',
    '01-dia/01-colosseum/0002_01-01-002_colosseum.png',
    '01-dia/02-pantheon/0003_01-02-001_pantheon.png',
    '03-dia/01-vatican-museums/0004_03-01-001_vatican-museums.png',
  ]);

  // Flat basenames preserve Google Photos import sequence.
  const basenames = inspected.names
    .filter((name) => name !== 'manifest.json')
    .map((name) => name.split('/').pop()!);
  expect([...basenames].reverse().sort()).toEqual(basenames);

  expect(inspected.manifest.trip).toMatchObject({
    title: 'Roma & Vaticano',
    startDate: '2027-04-10',
    endDate: '2027-04-12',
  });
  expect(inspected.manifest.totals).toMatchObject({
    media: 4,
    stopsWithMedia: 3,
    highlights: 2,
  });
  expect(inspected.manifest.storyHighlights).toEqual([
    expect.objectContaining({
      storyOrder: 1,
      mediaId: 'm-vat-1',
      path: '03-dia/01-vatican-museums/0004_03-01-001_vatican-museums.png',
    }),
    expect.objectContaining({
      storyOrder: 2,
      mediaId: 'm-col-1',
      path: '01-dia/01-colosseum/0001_01-01-001_colosseum.png',
    }),
  ]);
});
