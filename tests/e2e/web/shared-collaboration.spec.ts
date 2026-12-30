import { expect, test, type Page } from '@playwright/test';

const WORKER_API = 'http://127.0.0.1:8787/api';

// Valid 1x1 PNG (matches Worker magic-byte check and canvas compression in Chromium).
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const SAMPLE_PNG_BUFFER = Buffer.from(SAMPLE_PNG_BASE64, 'base64');

test.use({ timezoneId: 'Europe/Rome' });

async function enableLocalWorker(page: Page) {
  await page.addInitScript((apiBase) => {
    const win = window as Window & {
      __ANDIA_TEST_API_URL__?: string;
      __ANDIA_TEST_POLL_MS__?: number;
    };
    win.__ANDIA_TEST_API_URL__ = apiBase;
    win.__ANDIA_TEST_POLL_MS__ = 1000;
  }, WORKER_API);
}

async function createAndShareTrip(
  page: Page,
  tripName: string,
  stopName: string,
  ownerName: string,
) {
  await page.goto('/');
  await page.getByPlaceholder('Rome').fill(tripName);
  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();

  await page.getByTestId('add-stop-fab').click();
  await page.getByTestId('place-name-input').fill(stopName);
  await page.getByTestId('save-button').click();
  await expect(page.getByText(stopName, { exact: true })).toBeVisible();

  await page.getByTestId('share-trip-button').click();
  await page.getByTestId('share-owner-name-input').fill(ownerName);
  await page.getByTestId('create-share-link-button').click();

  const linkEl = page.getByTestId('share-link-value');
  await expect(linkEl).toBeVisible();
  const fullLink = (await linkEl.textContent())?.trim() ?? '';
  const token = fullLink.split('/t/')[1] ?? '';
  expect(token.length).toBeGreaterThanOrEqual(16);

  await page.getByTestId('share-modal-close').click();
  await expect(page.getByTestId('header-shared-badge')).toBeVisible();
  return token;
}

test('two browser contexts sync stops, photos (R2 signed URLs), videos stay local, and removals sync', async ({
  browser,
}) => {
  test.setTimeout(60000);

  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();

  try {
    await enableLocalWorker(pageA);
    await enableLocalWorker(pageB);

    // Context A creates and shares the trip.
    const shareToken = await createAndShareTrip(pageA, 'Lisbon Live', 'Alfama', 'Drigo');

    // Context B joins from a clean browser without onboarding.
    await pageB.goto(`/t/${shareToken}`);
    await expect(pageB.getByTestId('shared-trip-preview')).toBeVisible();
    await expect(pageB.getByTestId('shared-preview-title')).toHaveText('Lisbon Live');
    await pageB.getByTestId('collaborator-name-input').fill('Ana');
    await pageB.getByTestId('join-shared-trip-button').click();
    await expect(pageB.getByText('Alfama', { exact: true })).toBeVisible();
    await expect(pageB.getByTestId('sync-status-pill')).toContainText('Synced');

    // Context B adds a new stop.
    await pageB.getByTestId('add-stop-fab').click();
    await pageB.getByTestId('place-name-input').fill('Pastéis de Belém');
    await pageB.getByTestId('save-button').click();
    await expect(pageB.getByText('Pastéis de Belém', { exact: true })).toBeVisible();

    // Context B opens Alfama and attaches a photo + a local-only video.
    await pageB.getByText('Alfama', { exact: true }).click();
    const screenB = pageB.getByTestId('place-screen');
    await expect(screenB).toBeVisible();

    const photoChooserPromise = pageB.waitForEvent('filechooser');
    await screenB.getByTestId('media-gallery-button').click();
    const photoChooser = await photoChooserPromise;
    await photoChooser.setFiles({
      name: 'alfama.png',
      mimeType: 'image/png',
      buffer: SAMPLE_PNG_BUFFER,
    });
    await expect(screenB.getByTestId('media-item-0')).toBeVisible();
    await expect(screenB.getByTestId('media-uploader-0')).toHaveText('Ana');

    const videoChooserPromise = pageB.waitForEvent('filechooser');
    await screenB.getByTestId('media-gallery-button').click();
    const videoChooser = await videoChooserPromise;
    await videoChooser.setFiles({
      name: 'clip.mp4',
      mimeType: 'video/mp4',
      buffer: Buffer.from([0, 0, 0, 24, 102, 116, 121, 112, 109, 112, 52, 50]),
    });
    await expect(screenB.getByTestId('video-local-only-badge')).toBeVisible();

    // Wait for B's photo upload and storage usage update to confirm against real Worker R2.
    await expect(screenB.getByTestId('media-upload-status-0')).toHaveCount(0, { timeout: 15000 });
    await expect(screenB.getByTestId('media-upload-retry-0')).toHaveCount(0);

    // Context A receives B's new stop automatically.
    await expect(pageA.getByText('Pastéis de Belém', { exact: true })).toBeVisible({
      timeout: 15000,
    });

    // Context A opens Alfama and sees B's shared photo (with uploader name) and NOT B's local video.
    await pageA.getByText('Alfama', { exact: true }).click();
    const screenA = pageA.getByTestId('place-screen');
    await expect(screenA.getByTestId('media-item-0')).toBeVisible({ timeout: 15000 });
    await expect(screenA.getByTestId('media-uploader-0')).toHaveText('Ana');
    await expect(screenA.getByTestId('media-video-badge')).toHaveCount(0);
    await expect(screenA.locator('img').first()).toBeVisible({ timeout: 15000 });
    await expect
      .poll(async () =>
        screenA
          .locator('img')
          .first()
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBeGreaterThan(0);

    // Context A sees B's photo in Album tab too.
    await screenA.getByTestId('place-back-button').click();
    await pageA.getByRole('tab', { name: 'Album' }).click();
    const albumA = pageA.getByTestId('album-screen');
    await expect(albumA.locator('[data-testid^="album-photo-image-"]')).toHaveCount(1, {
      timeout: 15000,
    });

    // Context A removes B's photo; B sees it disappear after sync.
    await pageA.getByRole('tab', { name: 'Timeline' }).click();
    await pageA.getByTestId('timeline-place-title').filter({ hasText: 'Alfama' }).click();
    await screenA.getByTestId('media-item-0').click();
    pageA.once('dialog', (dialog) => dialog.accept());
    await pageA.getByTestId('media-viewer-remove').click();
    await expect(screenA.getByTestId('media-empty-state')).toBeVisible();

    // B should still have only its local-only video once the remote tombstone syncs.
    await expect(screenB.getByTestId('media-count-badge')).toContainText('1 / 4', {
      timeout: 15000,
    });
    await expect(screenB.getByTestId('video-local-only-badge')).toBeVisible();
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test('enforces owner-only link rotation against live Worker and invalidates old links', async ({
  browser,
  request,
}) => {
  test.setTimeout(60000);

  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const contextC = await browser.newContext();
  const contextD = await browser.newContext();
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();
  const pageC = await contextC.newPage();
  const pageD = await contextD.newPage();

  try {
    await enableLocalWorker(pageA);
    await enableLocalWorker(pageB);
    await enableLocalWorker(pageC);
    await enableLocalWorker(pageD);

    const oldToken = await createAndShareTrip(pageA, 'Porto Auth', 'Ribeira', 'Drigo');

    // shareToken must NEVER rotate links (real Worker returns 403).
    const forbiddenRotate = await request.post(`${WORKER_API}/shared/links/rotate`, {
      headers: { Authorization: `Bearer ${oldToken}` },
    });
    expect(forbiddenRotate.status()).toBe(403);

    // Collaborator B joins with oldToken.
    await pageB.goto(`/t/${oldToken}`);
    await pageB.getByTestId('collaborator-name-input').fill('Ana');
    await pageB.getByTestId('join-shared-trip-button').click();
    await expect(pageB.getByTestId('sync-status-pill')).toContainText('Synced');

    // Owner A rotates link.
    await pageA.getByTestId('share-trip-button').click();
    pageA.once('dialog', (dialog) => dialog.accept());
    await pageA.getByTestId('rotate-share-link-button').click();
    await expect
      .poll(async () => {
        const text = (await pageA.getByTestId('share-link-value').textContent())?.trim() ?? '';
        return text.split('/t/')[1] ?? '';
      })
      .not.toBe(oldToken);
    const newLink = (await pageA.getByTestId('share-link-value').textContent())?.trim() ?? '';
    const newToken = newLink.split('/t/')[1] ?? '';

    // Old link is immediately inactive for Context C and Context B.
    await pageC.goto(`/t/${oldToken}`);
    await expect(pageC.getByTestId('shared-link-invalid')).toBeVisible();
    await expect(pageB.getByTestId('sync-status-pill')).toContainText('Link inactive', {
      timeout: 15000,
    });

    // New link works for Context D.
    await pageD.goto(`/t/${newToken}`);
    await expect(pageD.getByTestId('shared-trip-preview')).toBeVisible();
    await expect(pageD.getByTestId('shared-preview-title')).toHaveText('Porto Auth');
  } finally {
    await contextA.close();
    await contextB.close();
    await contextC.close();
    await contextD.close();
  }
});

test('syncs offline edits from collaborator B to owner A once reconnected', async ({ browser }) => {
  test.setTimeout(60000);

  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const pageA = await contextA.newPage();
  const pageB = await contextB.newPage();

  try {
    await enableLocalWorker(pageA);
    await enableLocalWorker(pageB);

    const shareToken = await createAndShareTrip(pageA, 'Offline Trip', 'Central Station', 'Drigo');

    await pageB.goto(`/t/${shareToken}`);
    await pageB.getByTestId('collaborator-name-input').fill('Ana');
    await pageB.getByTestId('join-shared-trip-button').click();
    await expect(pageB.getByTestId('sync-status-pill')).toContainText('Synced');

    // Warm lazy /modal route while online.
    await pageB.getByTestId('add-stop-fab').click();
    await expect(pageB.getByTestId('place-name-input')).toBeVisible();
    await pageB.getByText('Cancel', { exact: true }).click();

    await contextB.setOffline(true);
    await expect(pageB.getByTestId('sync-status-pill')).toContainText('Offline');

    await pageB.getByTestId('add-stop-fab').click();
    await pageB.getByTestId('place-name-input').fill('Offline Viewpoint');
    await pageB.getByTestId('save-button').click();
    await expect(pageB.getByTestId('sync-status-pill')).toContainText('Offline (1)');

    await contextB.setOffline(false);
    await expect(pageB.getByTestId('sync-status-pill')).toContainText('Synced', { timeout: 15000 });
    await expect(pageA.getByText('Offline Viewpoint', { exact: true })).toBeVisible({
      timeout: 15000,
    });
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test('real Worker rejects photo uploads over 5 MB with HTTP 413', async ({ request }) => {
  const createRes = await request.post(`${WORKER_API}/shared`, {
    headers: { 'Content-Type': 'application/json' },
    data: {
      author: 'Drigo',
      entities: [
        {
          kind: 'trip',
          id: 'big-trip',
          data: {
            title: 'Size Check',
            startDate: '2027-05-01',
            endDate: '2027-05-02',
            destinations: ['Rome'],
          },
        },
        {
          kind: 'place',
          id: 'big-place',
          data: {
            tripId: 'big-trip',
            title: 'Colosseum',
            city: 'Rome',
            date: '2027-05-01',
            category: 'attraction',
            status: 'planned',
            sequenceOrder: 0,
          },
        },
      ],
    },
  });
  expect(createRes.status()).toBe(201);
  const created = (await createRes.json()) as { shareToken: string; ownerToken: string };

  const oversize = Buffer.alloc(5 * 1024 * 1024 + 1024);
  oversize[0] = 0xff;
  oversize[1] = 0xd8;
  oversize[2] = 0xff;

  const uploadRes = await request.put(`${WORKER_API}/shared/media/too-big`, {
    headers: {
      Authorization: `Bearer ${created.shareToken}`,
      'Content-Type': 'image/jpeg',
      'X-Place-Id': 'big-place',
    },
    data: oversize,
  });
  expect(uploadRes.status()).toBe(413);
  const body = (await uploadRes.json()) as { error?: string };
  expect(body.error).toContain('5 MB');

  await request.delete(`${WORKER_API}/shared`, {
    headers: { Authorization: `Bearer ${created.ownerToken}` },
  });
});
