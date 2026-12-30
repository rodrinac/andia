import { expect, test, type Page } from '@playwright/test';

const API_BASE = 'https://andia-test.workers.dev/api';
const TRIP_STORAGE_KEY = 'andia_trip_data';
const SHARING_STORAGE_KEY = 'andia_sharing_data';
const SHARE_TOKEN = 'shareToken1234567890CD';
const OWNER_TOKEN = 'ownerToken1234567890AB';

test.use({ timezoneId: 'Europe/Rome' });

async function enableTestApi(page: Page) {
  await page.addInitScript((apiBase) => {
    const win = window as Window & {
      __ANDIA_TEST_API_URL__?: string;
      __ANDIA_TEST_POLL_MS__?: number;
    };
    win.__ANDIA_TEST_API_URL__ = apiBase;
    win.__ANDIA_TEST_POLL_MS__ = 1500;
  }, API_BASE);
}

async function seedSharedTrip(page: Page) {
  const tripData = {
    schemaVersion: 4,
    trips: [
      {
        id: 'trip-shared',
        title: 'Lisbon',
        emoji: '🇵🇹',
        startDate: '2027-05-01',
        endDate: '2027-05-03',
        destinations: ['Lisbon'],
      },
    ],
    activeTripId: 'trip-shared',
    places: [
      {
        id: 'place-1',
        tripId: 'trip-shared',
        title: 'Alfama',
        city: 'Lisbon',
        category: 'attraction',
        date: '2027-05-01',
        sequenceOrder: 0,
        status: 'planned',
      },
    ],
    media: [],
  };
  const sharingData = {
    displayName: 'Drigo',
    byLocalTripId: {
      'trip-shared': {
        localTripId: 'trip-shared',
        sharedTripId: 'trp_sync_1',
        remoteTripEntityId: 'trip-shared',
        role: 'owner',
        shareToken: SHARE_TOKEN,
        ownerToken: OWNER_TOKEN,
        lastRev: 1,
        sharedAt: '2026-12-30T00:00:00.000Z',
      },
    },
  };

  await page.addInitScript(
    ({ tripKey, sharingKey, tripPayload, sharingPayload }) => {
      if (!window.localStorage.getItem(tripKey)) {
        window.localStorage.setItem(tripKey, JSON.stringify(tripPayload));
      }
      if (!window.localStorage.getItem(sharingKey)) {
        window.localStorage.setItem(sharingKey, JSON.stringify(sharingPayload));
      }
    },
    {
      tripKey: TRIP_STORAGE_KEY,
      sharingKey: SHARING_STORAGE_KEY,
      tripPayload: tripData,
      sharingPayload: sharingData,
    },
  );
}

test('unshared trips make zero /api/shared network calls even when API URL is set', async ({
  page,
}) => {
  await enableTestApi(page);

  let sharedCalls = 0;
  await page.route(`${API_BASE}/shared**`, async (route) => {
    sharedCalls += 1;
    await route.abort();
  });

  await page.goto('/');
  await page.getByPlaceholder('Rome').fill('Rome');
  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();

  await page.getByTestId('add-stop-fab').click();
  await page.getByTestId('place-name-input').fill('Colosseum');
  await page.getByTestId('save-button').click();
  await expect(page.getByText('Colosseum', { exact: true })).toBeVisible();

  await page.waitForTimeout(1800);
  expect(sharedCalls).toBe(0);
  await expect(page.getByTestId('sync-status-pill')).toHaveCount(0);
});

test('pushes local stop edits and pulls remote collaborator stops into timeline', async ({
  page,
}) => {
  await enableTestApi(page);
  await seedSharedTrip(page);

  const pushedPayloads: Array<{ author?: string; changes: Array<{ kind: string; id: string }> }> =
    [];
  let rev = 1;
  let pulledRemote = false;

  await page.route(`${API_BASE}/shared/changes**`, async (route) => {
    const req = route.request();
    expect(req.headers().authorization).toBe(`Bearer ${OWNER_TOKEN}`);

    if (req.method() === 'POST') {
      const body = req.postDataJSON() as {
        author?: string;
        changes: Array<{ kind: string; id: string; data?: Record<string, unknown> }>;
      };
      pushedPayloads.push(body);
      rev += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tripId: 'trp_sync_1',
          rev,
          mediaBytes: 0,
          entities: body.changes.map((c) => ({
            kind: c.kind,
            id: c.id,
            rev,
            data: c.data ?? null,
            deleted: false,
            updatedBy: body.author ?? null,
            updatedAt: '2026-12-30T03:00:00.000Z',
          })),
        }),
      });
      return;
    }

    const url = new URL(req.url());
    const since = Number(url.searchParams.get('since') ?? '0');
    const changes =
      !pulledRemote && since >= 1
        ? (() => {
            pulledRemote = true;
            rev += 1;
            return [
              {
                kind: 'place',
                id: 'place-remote-1',
                rev,
                data: {
                  tripId: 'trip-shared',
                  title: 'Pastéis de Belém',
                  city: 'Lisbon',
                  category: 'food',
                  date: '2027-05-01',
                  sequenceOrder: 1,
                  status: 'planned',
                },
                deleted: false,
                updatedBy: 'Ana',
                updatedAt: '2026-12-30T03:01:00.000Z',
              },
            ];
          })()
        : [];

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        tripId: 'trp_sync_1',
        rev,
        since,
        nextSince: rev,
        hasMore: false,
        mediaBytes: 0,
        changes,
      }),
    });
  });

  await page.goto('/');
  await expect(page.getByText('Pastéis de Belém', { exact: true })).toBeVisible();
  await expect(page.getByTestId('sync-status-pill')).toContainText('Synced');

  await page.getByTestId('add-stop-fab').click();
  await page.getByTestId('place-name-input').fill('LX Factory');
  await page.getByTestId('save-button').click();
  await expect(page.getByText('LX Factory', { exact: true })).toBeVisible();

  await expect.poll(() => pushedPayloads.length).toBeGreaterThanOrEqual(1);
  expect(pushedPayloads[0]?.author).toBe('Drigo');
  expect(pushedPayloads[0]?.changes.some((c) => c.kind === 'place')).toBe(true);
  await expect(page.getByTestId('sync-status-pill')).toContainText('Synced');
});

test('queues edits offline across reload and flushes when reconnected without losing local edits', async ({
  page,
  context,
}) => {
  await enableTestApi(page);
  await seedSharedTrip(page);

  const pushedTitles: string[] = [];
  let rev = 1;

  await page.route(`${API_BASE}/shared/changes**`, async (route) => {
    const req = route.request();
    if (req.method() === 'POST') {
      const body = req.postDataJSON() as {
        changes: Array<{ kind: string; id: string; data?: { title?: string } }>;
      };
      for (const change of body.changes) {
        if (change.data?.title) pushedTitles.push(change.data.title);
      }
      rev += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tripId: 'trp_sync_1',
          rev,
          mediaBytes: 0,
          entities: [],
        }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        tripId: 'trp_sync_1',
        rev,
        since: 1,
        nextSince: rev,
        hasMore: false,
        mediaBytes: 0,
        changes: [],
      }),
    });
  });

  await page.goto('/');
  await expect(page.getByTestId('sync-status-pill')).toContainText('Synced');

  // Warm the async /modal route chunk while online so dev-server navigation works offline.
  await page.getByTestId('add-stop-fab').click();
  await expect(page.getByTestId('place-name-input')).toBeVisible();
  await page.getByText('Cancel', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();

  await context.setOffline(true);
  await expect(page.getByTestId('sync-status-pill')).toContainText('Offline');

  await page.getByTestId('add-stop-fab').click();
  await page.getByTestId('place-name-input').fill('Time Out Market');
  await page.getByTestId('save-button').click();
  await expect(page.getByText('Time Out Market', { exact: true })).toBeVisible();
  await expect(page.getByTestId('sync-status-pill')).toContainText('Offline (1)');

  // Reload while staying offline (Playwright serves cached localhost or reconnects after verifying localStorage).
  await expect
    .poll(async () => {
      const raw = await page.evaluate(
        (key) => window.localStorage.getItem(key),
        SHARING_STORAGE_KEY,
      );
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed?.byLocalTripId?.['trip-shared']?.pendingChanges?.length ?? 0;
    })
    .toBe(1);

  await context.setOffline(false);
  await expect.poll(() => pushedTitles).toContain('Time Out Market');
  await expect(page.getByTestId('sync-status-pill')).toContainText('Synced');
});

test('shows Link inactive banner when server returns 404 on sync and keeps local stops intact', async ({
  page,
}) => {
  await enableTestApi(page);
  await seedSharedTrip(page);

  await page.route(`${API_BASE}/shared/changes**`, async (route) => {
    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Shared trip not found.' }),
    });
  });

  await page.goto('/');
  await expect(page.getByTestId('sync-status-pill')).toContainText('Link inactive');
  await expect(page.getByTestId('sync-error-banner')).toContainText(
    'This share link is no longer active. Your local copy is safe.',
  );
  await expect(page.getByText('Alfama', { exact: true })).toBeVisible();
});
