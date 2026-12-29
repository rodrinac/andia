import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test, type Page } from '@playwright/test';

const STORAGE_KEY = 'andia_trip_data';
const IDB_NAME = 'andia_media';
const IDB_STORE = 'blobs';

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const TINY_PNG = Buffer.from(TINY_PNG_BASE64, 'base64');
const TINY_PNG_DATA_URI = `data:image/png;base64,${TINY_PNG_BASE64}`;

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

async function countIdbKeys(page: Page): Promise<number> {
  return page.evaluate(
    async ({ dbName, storeName }) =>
      new Promise<number>((resolve, reject) => {
        const request = indexedDB.open(dbName, 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(storeName)) {
            db.createObjectStore(storeName);
          }
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction(storeName, 'readonly');
          const countReq = tx.objectStore(storeName).count();
          countReq.onerror = () => reject(countReq.error);
          countReq.onsuccess = () => {
            const count = countReq.result;
            db.close();
            resolve(count);
          };
        };
      }),
    { dbName: IDB_NAME, storeName: IDB_STORE },
  );
}

async function waitForLoadedImages(page: Page, testIdPrefix: string, expectedCount: number) {
  const images = page.locator(`[data-testid^="${testIdPrefix}"] img`);
  await expect(images).toHaveCount(expectedCount);
  await expect
    .poll(async () =>
      images.evaluateAll((els) =>
        els.every((el) => {
          const img = el as HTMLImageElement;
          return img.complete && img.naturalWidth > 0;
        }),
      ),
    )
    .toBe(true);
}

async function inspectZip(zipPath: string) {
  const raw = execFileSync(
    'python3',
    [
      '-c',
      [
        'import json, sys, zipfile',
        'with zipfile.ZipFile(sys.argv[1], "r") as zf:',
        '    assert zf.testzip() is None',
        '    names = zf.namelist()',
        '    manifest = json.loads(zf.read("manifest.json").decode("utf-8"))',
        '    media_names = [n for n in names if n != "manifest.json"]',
        '    png_headers = [zf.read(n)[:4] == b"\\x89PNG" for n in media_names]',
        'print(json.dumps({"names": names, "manifest": manifest, "pngHeaders": png_headers}))',
      ].join('\n'),
      zipPath,
    ],
    { encoding: 'utf-8' },
  );
  return JSON.parse(raw.trim()) as {
    names: string[];
    manifest: { totals: { media: number }; missingFiles: unknown[] };
    pngHeaders: boolean[];
  };
}

test('persists web photos across reload, renders in album, exports to zip, and cleans up IndexedDB', async ({
  page,
}) => {
  await seedStorage(page, {
    schemaVersion: 3,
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

  await page.goto('/');
  await page
    .getByTestId('timeline-place-title')
    .filter({ hasText: /^Colosseum$/ })
    .click();
  const placeScreen = page.getByTestId('place-screen');
  await expect(placeScreen).toBeVisible();

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    placeScreen.getByTestId('media-gallery-button').click(),
  ]);
  await chooser.setFiles([
    { name: 'shot-1.png', mimeType: 'image/png', buffer: TINY_PNG },
    { name: 'shot-2.png', mimeType: 'image/png', buffer: TINY_PNG },
  ]);

  await expect(placeScreen.getByTestId('media-count-badge')).toHaveText('2 / 4');
  await expect
    .poll(async () => {
      const raw = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return (parsed?.media ?? []).map((item: { uri: string }) =>
        item.uri.startsWith('idb://media/'),
      );
    })
    .toEqual([true, true]);
  await expect.poll(() => countIdbKeys(page)).toBe(2);

  // Reloading keeps both photos visible with decoded dimensions on the Place screen.
  await page.reload();
  await expect(page.getByTestId('place-screen')).toBeVisible();
  await expect(page.getByTestId('media-count-badge')).toHaveText('2 / 4');
  await waitForLoadedImages(page, 'media-item-', 2);

  // Album renders both photos and exports them inside the .zip archive.
  await page.getByTestId('place-back-button').click();
  await page.getByRole('tab', { name: 'Album' }).click();
  await expect(page.getByTestId('album-screen')).toBeVisible();
  await waitForLoadedImages(page, 'album-photo-image-place-colosseum-', 2);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('album-export-package').click(),
  ]);
  const zipPath = await download.path();
  expect(zipPath).toBeTruthy();
  const inspected = await inspectZip(zipPath!);
  expect(inspected.manifest.totals.media).toBe(2);
  expect(inspected.manifest.missingFiles).toEqual([]);
  expect(inspected.pngHeaders).toEqual([true, true]);

  // Removing one photo deletes its blob; deleting the stop deletes the remaining blob.
  await page.getByRole('tab', { name: 'Timeline' }).click();
  await page
    .getByTestId('timeline-place-title')
    .filter({ hasText: /^Colosseum$/ })
    .click();
  await page.getByTestId('media-item-0').click();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByTestId('media-viewer-remove').click();
  await page.getByTestId('media-viewer-close').click();
  await expect(page.getByTestId('media-count-badge')).toHaveText('1 / 4');
  await expect.poll(() => countIdbKeys(page)).toBe(1);

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByTestId('delete-place-button').click();
  await expect(
    page.getByTestId('timeline-place-title').filter({ hasText: /^Colosseum$/ }),
  ).toHaveCount(0);
  await expect.poll(() => countIdbKeys(page)).toBe(0);
});

test('persists web photos across closing and reopening a persistent browser context', async ({
  baseURL,
}) => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'andia-pw-profile-'));
  const targetUrl = baseURL ?? 'http://127.0.0.1:4173';
  let context1: Awaited<ReturnType<typeof chromium.launchPersistentContext>> | undefined;
  let context2: Awaited<ReturnType<typeof chromium.launchPersistentContext>> | undefined;

  try {
    context1 = await chromium.launchPersistentContext(userDataDir, {
      viewport: { width: 1280, height: 800 },
      timezoneId: 'Europe/Rome',
    });
    const page1 = context1.pages()[0] ?? (await context1.newPage());
    await page1.goto(targetUrl);
    await page1.getByPlaceholder('Rome').fill('Rome');
    await page1.getByText('Create Trip', { exact: true }).click();
    await expect(page1.getByTestId('add-stop-fab')).toBeVisible();

    await page1.getByTestId('add-stop-fab').click();
    await page1.getByTestId('place-name-input').fill('Colosseum');
    await page1.getByTestId('save-button').click();
    await page1
      .getByTestId('timeline-place-title')
      .filter({ hasText: /^Colosseum$/ })
      .click();
    await expect(page1.getByTestId('place-screen')).toBeVisible();

    const [chooser] = await Promise.all([
      page1.waitForEvent('filechooser'),
      page1.getByTestId('media-gallery-button').click(),
    ]);
    await chooser.setFiles([
      { name: 'persist-1.png', mimeType: 'image/png', buffer: TINY_PNG },
      { name: 'persist-2.png', mimeType: 'image/png', buffer: TINY_PNG },
    ]);

    await expect(page1.getByTestId('media-count-badge')).toHaveText('2 / 4');
    await waitForLoadedImages(page1, 'media-item-', 2);
    await expect.poll(() => countIdbKeys(page1)).toBe(2);
    await context1.close();
    context1 = undefined;

    context2 = await chromium.launchPersistentContext(userDataDir, {
      viewport: { width: 1280, height: 800 },
      timezoneId: 'Europe/Rome',
    });
    const page2 = context2.pages()[0] ?? (await context2.newPage());
    await page2.goto(targetUrl);
    await page2
      .getByTestId('timeline-place-title')
      .filter({ hasText: /^Colosseum$/ })
      .click();
    await expect(page2.getByTestId('media-count-badge')).toHaveText('2 / 4');
    await waitForLoadedImages(page2, 'media-item-', 2);

    await page2.getByTestId('place-back-button').click();
    await page2.getByRole('tab', { name: 'Album' }).click();
    await waitForLoadedImages(page2, 'album-photo-image-', 2);
  } finally {
    await context1?.close();
    await context2?.close();
    rmSync(userDataDir, { recursive: true, force: true });
  }
});

test('migrates legacy blob: items to unavailable placeholders, excludes them from highlights/export, and supports Add again and Remove', async ({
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
        endDate: '2027-04-10',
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
    media: [
      {
        id: 'm-live',
        placePinId: 'place-colosseum',
        type: 'photo',
        uri: TINY_PNG_DATA_URI,
        createdAt: '2027-04-10T09:00:00.000Z',
        sortOrder: 0,
      },
      {
        id: 'm-dead-1',
        placePinId: 'place-colosseum',
        type: 'photo',
        uri: 'blob:http://127.0.0.1:4173/dead-1',
        createdAt: '2027-04-10T09:05:00.000Z',
        sortOrder: 1,
        isHighlight: true,
        storyOrder: 0,
      },
      {
        id: 'm-dead-2',
        placePinId: 'place-colosseum',
        type: 'photo',
        uri: 'blob:http://127.0.0.1:4173/dead-2',
        createdAt: '2027-04-10T09:10:00.000Z',
        sortOrder: 2,
      },
    ],
  });

  await page.goto('/');
  await expect
    .poll(async () => {
      const raw = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return {
        version: parsed?.schemaVersion,
        media: (parsed?.media ?? []).map(
          (item: { id: string; unavailable?: boolean; isHighlight?: boolean }) => ({
            id: item.id,
            unavailable: item.unavailable ?? false,
            isHighlight: item.isHighlight ?? false,
          }),
        ),
      };
    })
    .toEqual({
      version: 3,
      media: [
        { id: 'm-live', unavailable: false, isHighlight: false },
        { id: 'm-dead-1', unavailable: true, isHighlight: false },
        { id: 'm-dead-2', unavailable: true, isHighlight: false },
      ],
    });

  // Album excludes unavailable items from Highlights, Carousels, and Export archive.
  await page.getByRole('tab', { name: 'Album' }).click();
  await expect(page.getByTestId('album-filter-highlights')).toContainText('Highlights (0)');
  await expect(page.getByTestId('album-filter-carousels')).toContainText('Carousels (0)');
  await expect(page.getByTestId('media-unavailable')).toHaveCount(2);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('album-export-package').click(),
  ]);
  await expect(page.getByTestId('album-export-banner-text')).toContainText('2 unavailable skipped');
  const zipPath = await download.path();
  expect(zipPath).toBeTruthy();
  const inspected = await inspectZip(zipPath!);
  expect(inspected.manifest.totals.media).toBe(1);

  // Place screen allows replacing an unavailable item in-place and removing another.
  await page.getByRole('tab', { name: 'Timeline' }).click();
  await page
    .getByTestId('timeline-place-title')
    .filter({ hasText: /^Colosseum$/ })
    .click();
  const placeScreen = page.getByTestId('place-screen');
  await expect(placeScreen).toBeVisible();
  await expect(placeScreen.getByTestId('media-unavailable')).toHaveCount(2);

  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    placeScreen.getByTestId('media-unavailable-readd').first().click(),
  ]);
  await chooser.setFiles({ name: 'replacement.png', mimeType: 'image/png', buffer: TINY_PNG });

  await expect(placeScreen.getByTestId('media-count-badge')).toHaveText('3 / 4');
  await expect(placeScreen.getByTestId('media-unavailable')).toHaveCount(1);
  await waitForLoadedImages(page, 'media-item-', 2);

  await page.reload();
  await expect(placeScreen).toBeVisible();
  await expect(placeScreen.getByTestId('media-count-badge')).toHaveText('3 / 4');
  await expect(placeScreen.getByTestId('media-unavailable')).toHaveCount(1);
  await waitForLoadedImages(page, 'media-item-', 2);

  await placeScreen.getByTestId('media-unavailable-remove').click();
  await expect(placeScreen.getByTestId('media-count-badge')).toHaveText('2 / 4');
  await expect(placeScreen.getByTestId('media-unavailable')).toHaveCount(0);
});

test('shows the unavailable placeholder when an idb:// blob is missing from IndexedDB', async ({
  page,
}) => {
  await seedStorage(page, {
    schemaVersion: 3,
    trips: [
      {
        id: 'trip-rome',
        title: 'Rome',
        emoji: '🏛️',
        startDate: '2027-04-10',
        endDate: '2027-04-10',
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
    media: [
      {
        id: 'm-missing',
        placePinId: 'place-colosseum',
        type: 'photo',
        uri: 'idb://media/trip-rome/place-colosseum/missing.png',
        createdAt: '2027-04-10T09:00:00.000Z',
        sortOrder: 0,
      },
    ],
  });

  await page.goto('/');
  await page
    .getByTestId('timeline-place-title')
    .filter({ hasText: /^Colosseum$/ })
    .click();

  await expect(page.getByTestId('media-unavailable')).toBeVisible();
  await expect(page.getByTestId('media-unavailable')).toContainText('Media unavailable');
  await expect(page.getByTestId('media-unavailable-readd')).toBeVisible();
  await expect(page.getByTestId('media-unavailable-remove')).toBeVisible();
  await expect(page.locator('[data-testid="media-unavailable"] img')).toHaveCount(0);
});
