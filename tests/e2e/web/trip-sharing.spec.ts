import { expect, test, type Page } from '@playwright/test';

const API_BASE = 'https://andia-test.workers.dev/api';
const INITIAL_SHARE_TOKEN = 'shareToken1234567890CD';
const ROTATED_SHARE_TOKEN = 'rotatedToken1234567890';
const OWNER_TOKEN = 'ownerToken1234567890AB';
const REVOKED_TOKEN = 'revokedToken1234567890';

test.use({ timezoneId: 'Europe/Rome' });

async function enableTestApi(page: Page) {
  await page.addInitScript((apiBase) => {
    (window as Window & { __ANDIA_TEST_API_URL__?: string }).__ANDIA_TEST_API_URL__ = apiBase;
  }, API_BASE);
}

test('hides Share button when EXPO_PUBLIC_ANDIA_API_URL is unset', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('Rome').fill('Rome');
  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();
  await expect(page.getByTestId('share-trip-button')).toHaveCount(0);
});

test('owner can share a trip, copy link, see badges, rotate link, and stop sharing', async ({
  page,
}) => {
  await enableTestApi(page);

  let createBody: Record<string, unknown> | null = null;
  let lastRotateAuth = '';
  let lastDeleteAuth = '';

  await page.route(`${API_BASE}/shared**`, async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();

    if (url === `${API_BASE}/shared` && method === 'POST') {
      createBody = req.postDataJSON() as Record<string, unknown>;
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          tripId: 'trp_e2e_1',
          shareToken: INITIAL_SHARE_TOKEN,
          ownerToken: OWNER_TOKEN,
          rev: 1,
        }),
      });
      return;
    }

    if (url === `${API_BASE}/shared/links/rotate` && method === 'POST') {
      lastRotateAuth = req.headers().authorization ?? '';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tripId: 'trp_e2e_1',
          shareToken: ROTATED_SHARE_TOKEN,
        }),
      });
      return;
    }

    if (url.startsWith(`${API_BASE}/shared/changes`) && method === 'GET') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tripId: 'trp_e2e_1',
          rev: 1,
          since: 1,
          nextSince: 1,
          hasMore: false,
          mediaBytes: 0,
          changes: [],
        }),
      });
      return;
    }

    if (url === `${API_BASE}/shared` && method === 'DELETE') {
      lastDeleteAuth = req.headers().authorization ?? '';
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tripId: 'trp_e2e_1',
          deleted: true,
        }),
      });
      return;
    }

    await route.abort();
  });

  await page.goto('/');
  await page.getByPlaceholder('Rome').fill('Lisbon');
  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();

  await page.getByTestId('add-stop-fab').click();
  await page.getByTestId('place-name-input').fill('Alfama');
  await page.getByTestId('save-button').click();
  await expect(page.getByText('Alfama', { exact: true })).toBeVisible();

  await page.getByTestId('share-trip-button').click();
  await expect(page.getByTestId('share-trip-modal')).toBeVisible();
  await expect(page.getByTestId('share-permission-warning')).toContainText(
    'Anyone with the link can view and edit this trip.',
  );

  await page.getByTestId('share-owner-name-input').fill('Drigo');
  await page.getByTestId('create-share-link-button').click();

  await expect(page.getByTestId('share-link-value')).toHaveText(
    `https://andia.expo.app/t/${INITIAL_SHARE_TOKEN}`,
  );
  // Owner token must never appear in UI or snapshot request body.
  await expect(page.getByTestId('share-trip-modal')).not.toContainText(OWNER_TOKEN);
  const serializedCreate = JSON.stringify(createBody);
  expect(serializedCreate).not.toContain(OWNER_TOKEN);
  expect(serializedCreate).not.toContain(INITIAL_SHARE_TOKEN);

  await page.getByTestId('copy-share-link-button').click();
  await expect(page.getByTestId('share-copied-feedback')).toBeVisible();

  await page.getByTestId('share-modal-close').click();
  await expect(page.getByTestId('header-shared-badge')).toBeVisible();

  // Check Timeline switcher badge.
  await page.getByRole('button', { name: 'Switch trip' }).click();
  await expect(page.locator('[data-testid^="switcher-shared-badge-"]')).toBeVisible();

  // Check Album header & switcher badges.
  await page.getByRole('tab', { name: 'Album' }).click();
  await expect(page.getByTestId('album-header-shared-badge')).toBeVisible();
  await page.getByTestId('album-switch-trip').click();
  await expect(page.locator('[data-testid^="album-switcher-shared-badge-"]')).toBeVisible();

  // Reload while on Album tab, confirm Album badge persists, then return to Timeline.
  await page.reload();
  await expect(page.getByTestId('album-header-shared-badge')).toBeVisible();
  await page.getByRole('tab', { name: 'Timeline' }).click();
  await expect(page.getByTestId('header-shared-badge')).toBeVisible();

  // Rotate link (confirm dialog).
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByTestId('share-trip-button').click();
  await page.getByTestId('rotate-share-link-button').click();
  await expect(page.getByTestId('share-link-value')).toHaveText(
    `https://andia.expo.app/t/${ROTATED_SHARE_TOKEN}`,
  );
  expect(lastRotateAuth).toBe(`Bearer ${OWNER_TOKEN}`);

  // Stop sharing (confirm dialog).
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByTestId('stop-sharing-button').click();
  await expect(page.getByTestId('create-share-link-button')).toBeVisible();
  expect(lastDeleteAuth).toBe(`Bearer ${OWNER_TOKEN}`);
  await page.getByTestId('share-modal-close').click();
  await expect(page.getByTestId('header-shared-badge')).toHaveCount(0);
});

test('collaborator joins from a fresh browser via /t/[token], scrubs URL, and avoids duplicates', async ({
  page,
}) => {
  await enableTestApi(page);

  await page.route(`${API_BASE}/shared/changes**`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        tripId: 'trp_collab_1',
        rev: 2,
        since: 2,
        nextSince: 2,
        hasMore: false,
        mediaBytes: 0,
        changes: [],
      }),
    });
  });

  await page.route(`${API_BASE}/shared`, async (route) => {
    const auth = route.request().headers().authorization;
    if (auth === `Bearer ${INITIAL_SHARE_TOKEN}`) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tripId: 'trp_collab_1',
          role: 'editor',
          rev: 2,
          mediaBytes: 0,
          mediaQuotaBytes: 200 * 1024 * 1024,
          hasActiveShareLink: true,
          entities: [
            {
              kind: 'trip',
              id: 'trip-shared-1',
              rev: 1,
              data: {
                title: 'Kyoto Spring',
                emoji: '🌸',
                startDate: '2027-04-01',
                endDate: '2027-04-04',
                destinations: ['Kyoto'],
              },
              deleted: false,
              updatedBy: 'Drigo',
              updatedAt: '2026-12-29T21:00:00Z',
            },
            {
              kind: 'place',
              id: 'place-shared-1',
              rev: 2,
              data: {
                tripId: 'trip-shared-1',
                title: 'Fushimi Inari',
                city: 'Kyoto',
                category: 'attraction',
                date: '2027-04-01',
                sequenceOrder: 0,
                status: 'planned',
              },
              deleted: false,
              updatedBy: 'Drigo',
              updatedAt: '2026-12-29T21:00:00Z',
            },
            {
              kind: 'media',
              id: 'media-shared-1',
              rev: 2,
              data: { placeId: 'place-shared-1', type: 'photo' },
              deleted: false,
              updatedBy: 'Drigo',
              updatedAt: '2026-12-29T21:00:00Z',
            },
          ],
        }),
      });
      return;
    }
    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Shared trip not found.' }),
    });
  });

  await page.goto(`/t/${INITIAL_SHARE_TOKEN}`);
  await expect(page.getByTestId('shared-trip-preview')).toBeVisible();
  await expect(page.getByTestId('shared-preview-title')).toHaveText('Kyoto Spring');
  await expect(page.getByTestId('shared-preview-counts')).toHaveText('1 stop · 1 photo');

  // Verify token is scrubbed from URL bar and privacy meta tags are rendered.
  expect(page.url()).not.toContain(INITIAL_SHARE_TOKEN);
  await expect(page.locator('meta[name="referrer"]')).toHaveAttribute('content', 'no-referrer');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, nofollow');

  await page.getByTestId('collaborator-name-input').fill('Ana');
  await page.getByTestId('join-shared-trip-button').click();

  // Lands directly on the joined trip timeline without onboarding.
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('Kyoto Spring', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Fushimi Inari', { exact: true })).toBeVisible();
  await expect(page.getByTestId('header-shared-badge')).toBeVisible();
  await expect(page.getByText('Create Trip', { exact: true })).toHaveCount(0);

  // Collaborators cannot see owner-only regenerate/stop actions.
  await page.getByTestId('share-trip-button').click();
  await expect(page.getByTestId('share-collaborator-notice')).toBeVisible();
  await expect(page.getByTestId('rotate-share-link-button')).toHaveCount(0);
  await expect(page.getByTestId('stop-sharing-button')).toHaveCount(0);
  await page.getByTestId('share-modal-close').click();

  // Re-opening the same invite does not duplicate the trip.
  await page.goto(`/t/${INITIAL_SHARE_TOKEN}`);
  await expect(page.getByTestId('shared-already-joined')).toBeVisible();
  await page.getByTestId('join-shared-trip-button').click();
  await expect(page).toHaveURL(/\/$/);

  await page.getByRole('button', { name: 'Switch trip' }).click();
  await expect(page.locator('[data-testid^="switcher-shared-badge-"]')).toHaveCount(1);
});

test('shows inactive state for revoked share link and scrubs URL', async ({ page }) => {
  await enableTestApi(page);

  await page.route(`${API_BASE}/shared/changes**`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        tripId: 'trp_collab_1',
        rev: 2,
        since: 2,
        nextSince: 2,
        hasMore: false,
        mediaBytes: 0,
        changes: [],
      }),
    });
  });

  await page.route(`${API_BASE}/shared`, async (route) => {
    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'Shared trip not found.' }),
    });
  });

  await page.goto(`/t/${REVOKED_TOKEN}`);
  await expect(page.getByTestId('shared-link-invalid')).toBeVisible();
  await expect(page.getByText('This link is no longer active')).toBeVisible();
  expect(page.url()).not.toContain(REVOKED_TOKEN);

  await page.getByTestId('shared-link-go-home').click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('Create Trip', { exact: true })).toBeVisible();
});

test('shows offline notice and disables cloud mutations in Share modal', async ({
  page,
  context,
}) => {
  await enableTestApi(page);

  await page.goto('/');
  await page.getByPlaceholder('Rome').fill('Porto');
  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();

  await context.setOffline(true);
  await page.getByTestId('share-trip-button').click();
  await expect(page.getByTestId('share-offline-banner')).toBeVisible();
  await expect(page.getByTestId('create-share-link-button')).toBeDisabled();
  await context.setOffline(false);
});
