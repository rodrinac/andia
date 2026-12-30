import { expect, test } from '@playwright/test';

const STORAGE_KEY = 'andia_trip_data';

test.use({ timezoneId: 'Europe/Rome' });

test('migrates unversioned v1 storage data to schemaVersion 4 without data loss', async ({
  page,
}) => {
  const legacyV1 = {
    trips: [
      {
        id: 'trip-italy',
        title: 'Italy in April',
        emoji: '🇮🇹',
        startDate: '2027-04-10',
        endDate: '2027-04-12',
        destinations: ['Rome', 'Naples'],
      },
    ],
    activeTripId: 'trip-italy',
    places: [
      {
        id: 'place-colosseum',
        tripId: 'trip-italy',
        title: 'Colosseum',
        city: 'Rome',
        category: 'attraction',
        date: '2027-04-10',
        startTime: '09:30',
        sequenceOrder: 0,
        status: 'visited',
        notes: 'Underground arena tour',
        coordinates: { latitude: 41.8902, longitude: 12.4922 },
      },
    ],
  };

  await page.addInitScript(
    ({ key, payload }) => {
      if (!window.localStorage.getItem(key)) {
        window.localStorage.setItem(key, JSON.stringify(payload));
      }
    },
    { key: STORAGE_KEY, payload: legacyV1 },
  );

  await page.goto('/');

  await expect(page.getByText('Italy in April', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Colosseum', { exact: true })).toBeVisible();

  await expect
    .poll(async () => {
      const raw = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    })
    .toEqual({
      schemaVersion: 4,
      trips: legacyV1.trips,
      activeTripId: 'trip-italy',
      places: legacyV1.places,
      media: [],
    });

  // Reloading keeps all migrated data intact.
  await page.reload();
  await expect(page.getByText('Colosseum', { exact: true })).toBeVisible();
});

test('migrates legacy v0 single-trip storage data without losing stops', async ({ page }) => {
  const legacyV0 = {
    trip: {
      id: 'trip-v0',
      title: '🍕 Naples Weekend',
      emoji: '🍕',
      startDate: '2027-04-14',
      endDate: '2027-04-15',
      destinations: ['Naples'],
    },
    places: [
      {
        id: 'place-spaccanapoli',
        tripId: 'trip-v0',
        title: 'Spaccanapoli',
        city: 'Naples',
        category: 'food',
        date: '2027-04-14',
        sequenceOrder: 0,
        status: 'planned',
      },
    ],
  };

  await page.addInitScript(
    ({ key, payload }) => {
      if (!window.localStorage.getItem(key)) {
        window.localStorage.setItem(key, JSON.stringify(payload));
      }
    },
    { key: STORAGE_KEY, payload: legacyV0 },
  );

  await page.goto('/');

  await expect(page.getByText('Naples Weekend', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Spaccanapoli', { exact: true })).toBeVisible();

  await expect
    .poll(async () => {
      const raw = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    })
    .toMatchObject({
      schemaVersion: 4,
      activeTripId: 'trip-v0',
      trips: [{ id: 'trip-v0', title: 'Naples Weekend', emoji: '🍕' }],
      places: [{ id: 'place-spaccanapoli', title: 'Spaccanapoli' }],
      media: [],
    });
});

test('migrates v2 absolute iOS media URI to a relative path at schemaVersion 4', async ({
  page,
}) => {
  const legacyV2 = {
    schemaVersion: 2,
    trips: [
      {
        id: 'trip-1',
        title: 'Rome',
        startDate: '2027-04-10',
        endDate: '2027-04-10',
        destinations: ['Rome'],
      },
    ],
    activeTripId: 'trip-1',
    places: [
      {
        id: 'place-1',
        tripId: 'trip-1',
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
        id: 'media-1',
        placePinId: 'place-1',
        type: 'photo',
        uri: 'file:///var/mobile/Containers/Data/Application/OLD-UUID/Documents/media/trip-1/place-1/photo.jpg',
        createdAt: '2027-04-10T10:00:00.000Z',
        sortOrder: 0,
      },
    ],
  };

  await page.addInitScript(
    ({ key, payload }) => {
      if (!window.localStorage.getItem(key)) {
        window.localStorage.setItem(key, JSON.stringify(payload));
      }
    },
    { key: STORAGE_KEY, payload: legacyV2 },
  );

  await page.goto('/');
  await expect(page.getByText('Colosseum', { exact: true })).toBeVisible();

  await expect
    .poll(async () => {
      const raw = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    })
    .toMatchObject({
      schemaVersion: 4,
      media: [{ id: 'media-1', uri: 'media/trip-1/place-1/photo.jpg' }],
    });
});

test('deleting a place removes its persisted media while keeping media on other stops', async ({
  page,
}) => {
  const seeded = {
    schemaVersion: 2,
    trips: [
      {
        id: 'trip-1',
        title: 'Rome',
        startDate: '2027-04-10',
        endDate: '2027-04-10',
        destinations: ['Rome'],
      },
    ],
    activeTripId: 'trip-1',
    places: [
      {
        id: 'place-1',
        tripId: 'trip-1',
        title: 'Colosseum',
        city: 'Rome',
        category: 'attraction',
        date: '2027-04-10',
        sequenceOrder: 0,
        status: 'planned',
      },
      {
        id: 'place-2',
        tripId: 'trip-1',
        title: 'Pantheon',
        city: 'Rome',
        category: 'attraction',
        date: '2027-04-10',
        sequenceOrder: 1,
        status: 'planned',
      },
    ],
    media: [
      {
        id: 'media-colosseum',
        placePinId: 'place-1',
        type: 'photo',
        uri: 'file:///colosseum.jpg',
        createdAt: '2027-04-10T10:00:00.000Z',
        caption: 'Morning sun',
        sortOrder: 0,
      },
      {
        id: 'media-pantheon',
        placePinId: 'place-2',
        type: 'photo',
        uri: 'file:///pantheon.jpg',
        createdAt: '2027-04-10T11:00:00.000Z',
        sortOrder: 0,
      },
    ],
  };

  await page.addInitScript(
    ({ key, payload }) => {
      if (!window.localStorage.getItem(key)) {
        window.localStorage.setItem(key, JSON.stringify(payload));
      }
    },
    { key: STORAGE_KEY, payload: seeded },
  );

  await page.goto('/');
  await page.getByText('Colosseum', { exact: true }).click();
  await expect(page.getByTestId('place-screen')).toBeVisible();

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByTestId('delete-place-button').click();

  await expect(page.getByText('Pantheon', { exact: true })).toBeVisible();
  await expect(page.getByText('Colosseum', { exact: true })).toHaveCount(0);

  await expect
    .poll(async () => {
      const raw = await page.evaluate((key) => window.localStorage.getItem(key), STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed?.media?.map((item: { id: string }) => item.id);
    })
    .toEqual(['media-pantheon']);
});
