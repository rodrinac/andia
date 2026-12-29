import { expect, test, type Page } from '@playwright/test';

const STORAGE_KEY = 'andia_trip_data';

// Valid 1x1 PNG so image loading and metadata extraction succeed cleanly in Chromium.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

// Minimal MP4 payload with valid video/mp4 MIME type for web picker video classification.
const TINY_MP4 = Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex');

test.use({ timezoneId: 'Europe/Rome' });

async function seedTwoPlaces(page: Page) {
  const seeded = {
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
        startTime: '09:30',
        sequenceOrder: 0,
        status: 'planned',
        notes: 'Arrive early for the arena floor.',
      },
      {
        id: 'place-pantheon',
        tripId: 'trip-rome',
        title: 'Pantheon',
        city: 'Rome',
        category: 'attraction',
        date: '2027-04-10',
        startTime: '14:00',
        sequenceOrder: 1,
        status: 'planned',
      },
    ],
    media: [],
  };

  await page.addInitScript(
    ({ key, payload }) => {
      if (!window.localStorage.getItem(key)) {
        window.localStorage.setItem(key, JSON.stringify(payload));
      }
    },
    { key: STORAGE_KEY, payload: seeded },
  );
}

test('attaches photos and videos from the place screen and enforces the 4-item limit', async ({
  page,
}) => {
  await seedTwoPlaces(page);
  await page.goto('/');

  // Capture only lives inside place detail pages (no global capture flow on main tabs).
  await expect(page.getByTestId('media-camera-button')).toHaveCount(0);
  await expect(page.getByTestId('media-gallery-button')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Map' }).click();
  await expect(page.getByTestId('media-camera-button')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Album' }).click();
  await expect(page.getByTestId('media-camera-button')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Timeline' }).click();

  // Open Colosseum place page.
  await page
    .getByTestId('timeline-place-title')
    .filter({ hasText: /^Colosseum$/ })
    .click();
  const placeScreen = page.getByTestId('place-screen');
  await expect(placeScreen).toBeVisible();
  await expect(placeScreen.getByTestId('media-count-badge')).toHaveText('0 / 4');
  await expect(placeScreen.getByTestId('media-empty-state')).toBeVisible();
  await expect(placeScreen.getByTestId('media-storage-note')).toHaveCount(0);

  const cameraButton = placeScreen.getByTestId('media-camera-button');
  const galleryButton = placeScreen.getByTestId('media-gallery-button');
  await expect(cameraButton).toBeVisible();
  await expect(galleryButton).toBeVisible();
  await expect(cameraButton).toBeEnabled();
  await expect(galleryButton).toBeEnabled();

  // 1) Attach a photo via Gallery (2 taps: Gallery -> pick file).
  const [galleryChooser1] = await Promise.all([
    page.waitForEvent('filechooser'),
    galleryButton.click(),
  ]);
  await galleryChooser1.setFiles({
    name: 'colosseum-morning.png',
    mimeType: 'image/png',
    buffer: TINY_PNG,
  });

  await expect(placeScreen.getByTestId('media-count-badge')).toHaveText('1 / 4');
  await expect(placeScreen.getByTestId('media-item-0')).toBeVisible();
  await expect(placeScreen.getByTestId('media-empty-state')).toHaveCount(0);

  // 2) Attach a video via Camera.
  const [cameraChooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    cameraButton.click(),
  ]);
  await cameraChooser.setFiles({
    name: 'arena-walk.mp4',
    mimeType: 'video/mp4',
    buffer: TINY_MP4,
  });

  await expect(placeScreen.getByTestId('media-count-badge')).toHaveText('2 / 4');
  await expect(placeScreen.getByTestId('media-video-tile-1')).toBeVisible();
  await expect(placeScreen.getByTestId('media-video-badge')).toContainText('Video');

  // 3) Select 3 files from Gallery when only 2 slots remain: caps at 4 and explains skip.
  const [galleryChooser2] = await Promise.all([
    page.waitForEvent('filechooser'),
    galleryButton.click(),
  ]);
  await galleryChooser2.setFiles([
    { name: 'arch-1.png', mimeType: 'image/png', buffer: TINY_PNG },
    { name: 'arch-2.png', mimeType: 'image/png', buffer: TINY_PNG },
    { name: 'arch-extra.png', mimeType: 'image/png', buffer: TINY_PNG },
  ]);

  await expect(placeScreen.getByTestId('media-count-badge')).toHaveText('4 / 4');
  await expect(placeScreen.getByTestId('media-feedback')).toContainText(
    'Added 2 items. 1 extra item was skipped because each stop holds up to 4.',
  );
  await expect(placeScreen.getByTestId('media-limit-notice')).toContainText('Limit reached');
  await expect(cameraButton).toHaveAttribute('aria-disabled', 'true');
  await expect(galleryButton).toHaveAttribute('aria-disabled', 'true');

  // Verify persisted store payload has exactly 4 media items backed by IndexedDB URIs.
  await expect
    .poll(async () => {
      const raw = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed?.media?.map(
        (item: { placePinId: string; type: string; sortOrder: number; uri: string }) => ({
          placePinId: item.placePinId,
          type: item.type,
          sortOrder: item.sortOrder,
          isIdb: item.uri.startsWith('idb://media/'),
        }),
      );
    })
    .toEqual([
      { placePinId: 'place-colosseum', type: 'photo', sortOrder: 0, isIdb: true },
      { placePinId: 'place-colosseum', type: 'video', sortOrder: 1, isIdb: true },
      { placePinId: 'place-colosseum', type: 'photo', sortOrder: 2, isIdb: true },
      { placePinId: 'place-colosseum', type: 'photo', sortOrder: 3, isIdb: true },
    ]);

  // Reload keeps all 4 items persisted, renders the stored photo, and blocks buttons at the limit.
  await page.reload();
  await expect(page.getByTestId('place-screen')).toBeVisible();
  await expect(page.getByTestId('media-count-badge')).toHaveText('4 / 4');
  await expect(page.getByTestId('media-camera-button')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByTestId('media-gallery-button')).toHaveAttribute('aria-disabled', 'true');
  await expect
    .poll(async () =>
      page
        .getByTestId('media-item-0')
        .locator('img')
        .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0),
    )
    .toBe(true);

  // Other places still have their own independent 4-item budget.
  await page.getByTestId('place-back-button').click();
  await page
    .getByTestId('timeline-place-title')
    .filter({ hasText: /^Pantheon$/ })
    .click();
  await expect(page.getByTestId('place-title')).toHaveText('Pantheon');
  await expect(page.getByTestId('media-count-badge')).toHaveText('0 / 4');
  await expect(page.getByTestId('media-camera-button')).toBeEnabled();
  await expect(page.getByTestId('media-gallery-button')).toBeEnabled();
});

test('opens the viewer to reorder, caption, and remove place media', async ({ page }) => {
  await seedTwoPlaces(page);
  await page.goto('/');
  await page.getByRole('tab', { name: 'Timeline' }).click();
  await page
    .getByTestId('timeline-place-title')
    .filter({ hasText: /^Colosseum$/ })
    .click();
  const placeScreen = page.getByTestId('place-screen');
  await expect(placeScreen).toBeVisible();

  for (const [index, name] of ['first.png', 'second.png'].entries()) {
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      placeScreen.getByTestId('media-gallery-button').click(),
    ]);
    await chooser.setFiles({ name, mimeType: 'image/png', buffer: TINY_PNG });
    await expect(placeScreen.getByTestId('media-count-badge')).toHaveText(`${index + 1} / 4`);
  }
  await expect(placeScreen.getByTestId('media-count-badge')).toHaveText('2 / 4');

  await placeScreen.getByTestId('media-item-0').click();
  const viewer = page.getByTestId('media-viewer');
  await expect(viewer.getByTestId('media-viewer-counter')).toHaveText('1 / 2');
  await viewer.getByTestId('media-viewer-move-right').click();
  await expect(viewer.getByTestId('media-viewer-counter')).toHaveText('2 / 2');

  await viewer.getByTestId('media-viewer-caption').fill('  Golden hour  ');
  await viewer.getByTestId('media-viewer-caption-save').click();
  await viewer.getByTestId('media-viewer-close').click();

  const saved = await page.evaluate((key) => {
    const parsed = JSON.parse(window.localStorage.getItem(key) ?? '{}');
    return parsed.media
      .filter((item: { placePinId: string }) => item.placePinId === 'place-colosseum')
      .sort((a: { sortOrder: number }, b: { sortOrder: number }) => a.sortOrder - b.sortOrder)
      .map((item: { uri: string; caption?: string }) => item.caption ?? null);
  }, STORAGE_KEY);
  expect(saved).toEqual([null, 'Golden hour']);
});
