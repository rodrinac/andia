import { expect, test, type Page } from '@playwright/test';

test.use({ timezoneId: 'Europe/Rome' });

async function createTrip(page: Page, place: string) {
  await page.goto('/');
  await page.getByPlaceholder('Rome').fill(place);
  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();
}

async function addStop(page: Page, name: string, location?: string) {
  await page.getByTestId('add-stop-fab').click();
  await page.getByTestId('place-name-input').fill(name);
  if (location) await page.getByTestId('location-input').fill(location);
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('timeline-place').filter({ hasText: name })).toBeVisible();
}

async function openMap(page: Page) {
  await page.getByRole('tab', { name: 'Map' }).click();
  await expect(page.getByTestId('trip-map')).toBeVisible();
  await expect(page.getByTestId('trip-map-canvas')).toBeVisible();
}

async function centerOf(page: Page) {
  const canvas = page.getByTestId('trip-map-canvas');
  const latitude = Number(await canvas.getAttribute('data-latitude'));
  const longitude = Number(await canvas.getAttribute('data-longitude'));
  return { latitude, longitude };
}

test('renders a Leaflet map centered on Rome and opens a stop from a pin', async ({ page }) => {
  await createTrip(page, 'Rome');
  await addStop(page, 'Colosseum', '41.89021, 12.492231');
  await openMap(page);

  await expect(page.getByTestId('map-region-label')).toHaveText('Rome');
  await expect(page.getByTestId('trip-map-canvas')).toHaveAttribute(
    'aria-label',
    'Map centered on Rome',
  );
  const center = await centerOf(page);
  expect(center.latitude).toBeCloseTo(41.9028, 2);
  expect(center.longitude).toBeCloseTo(12.4964, 2);

  await expect(page.getByTestId('map-pin-list')).toContainText('Colosseum');
  const marker = page.getByTestId('map-marker');
  await expect(marker).toHaveCount(1);
  expect(Number(await marker.getAttribute('data-latitude'))).toBeCloseTo(41.89021, 4);
  expect(Number(await marker.getAttribute('data-longitude'))).toBeCloseTo(12.492231, 4);
  await expect(page.getByTestId('map-next-stop')).toContainText('Colosseum');

  await page.getByTestId('trip-map-canvas').evaluate((node) => {
    (node as HTMLElement & { __andiaPan?: (x: number, y: number) => void }).__andiaPan?.(320, 40);
  });
  await expect
    .poll(async () => (await centerOf(page)).longitude, { timeout: 5000 })
    .not.toBeCloseTo(12.4964, 2);

  await page.getByTestId('map-recenter').click();
  await expect
    .poll(async () => (await centerOf(page)).latitude, { timeout: 5000 })
    .toBeCloseTo(41.9028, 2);
  await expect
    .poll(async () => (await centerOf(page)).longitude, { timeout: 5000 })
    .toBeCloseTo(12.4964, 2);

  await marker.click();
  await expect(page.getByTestId('place-title')).toHaveText('Colosseum');
});

test('centers the map on Naples', async ({ page }) => {
  await createTrip(page, 'Naples');
  await openMap(page);

  await expect(page.getByTestId('map-region-label')).toHaveText('Naples');
  const center = await centerOf(page);
  expect(center.latitude).toBeCloseTo(40.8518, 2);
  expect(center.longitude).toBeCloseTo(14.2681, 2);
});

test('frames Rome and Naples together when the trip includes both', async ({ page }) => {
  await createTrip(page, 'Rome');
  await page.getByTestId('edit-trip-button').click();
  await page.getByTestId('trip-destination-input').fill('Naples');
  await page.getByTestId('save-trip-button').click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();

  await openMap(page);
  await expect(page.getByTestId('map-region-label')).toHaveText('Rome & Naples');
  const center = await centerOf(page);
  expect(center.latitude).toBeGreaterThan(40.8518);
  expect(center.latitude).toBeLessThan(41.9028);
  expect(center.longitude).toBeGreaterThan(12.4964);
  expect(center.longitude).toBeLessThan(14.2681);
});

test('keeps pins and the stop list when map tiles fail', async ({ page }) => {
  await page.route('**/tile.openstreetmap.org/**', (route) => route.abort());
  await createTrip(page, 'Rome');
  await addStop(page, 'Colosseum', '41.89021, 12.492231');
  await openMap(page);

  await expect(page.getByTestId('map-tiles-offline')).toBeVisible();
  await expect(page.getByTestId('map-tiles-offline')).toContainText('stops are still listed');
  await expect(page.getByTestId('map-pin-list')).toContainText('Colosseum');
  await expect(page.getByTestId('map-marker')).toHaveCount(1);
  await expect(page.getByTestId('map-region-label')).toHaveText('Rome');

  await page.getByTestId('map-pin').filter({ hasText: 'Colosseum' }).click();
  await expect(page.getByTestId('place-title')).toHaveText('Colosseum');
});
