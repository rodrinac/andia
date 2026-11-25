import { expect, test, type Page } from '@playwright/test';

test.use({ timezoneId: 'Europe/Rome' });

const COLOSSEUM_LINK =
  'https://www.google.com/maps/place/Colosseum/@41.900000,12.500000,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d41.89021!4d12.492231';
const COLOSSEUM = '41.89021, 12.492231';
const PANTHEON = '41.898611, 12.476872';

async function createTrip(page: Page) {
  await page.goto('/');
  await page.getByPlaceholder('Rome').fill('Rome');
  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();
}

async function saveStop(page: Page, name: string, location?: string) {
  await page.getByTestId('add-stop-fab').click();
  await expect(page.getByText('New Stop', { exact: true })).toBeVisible();
  await page.getByTestId('place-name-input').fill(name);
  if (location) await page.getByTestId('location-input').fill(location);
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('timeline-place').filter({ hasText: name })).toBeVisible();
}

async function openPlace(page: Page, name: string) {
  await page.getByTestId('timeline-place').filter({ hasText: name }).click();
  await expect(page.getByTestId('place-title')).toHaveText(name);
}

async function markerPoint(page: Page) {
  const marker = page.getByTestId('map-marker');
  await expect(marker).toHaveCount(1);
  return {
    latitude: Number(await marker.getAttribute('data-latitude')),
    longitude: Number(await marker.getAttribute('data-longitude')),
  };
}

test('saves a Google Maps link as a pin and keeps it after reload', async ({ page }) => {
  await createTrip(page);
  await saveStop(page, 'Colosseum', COLOSSEUM_LINK);
  await openPlace(page, 'Colosseum');

  await expect(page.getByTestId('place-coordinates')).toHaveText(COLOSSEUM);
  await expect(page.getByTestId('place-location-map')).toHaveAttribute('data-ready', 'true', {
    timeout: 15000,
  });
  const preview = page.getByTestId('point-marker');
  expect(Number(await preview.getAttribute('data-latitude'))).toBeCloseTo(41.89021, 4);
  expect(Number(await preview.getAttribute('data-longitude'))).toBeCloseTo(12.492231, 4);

  await page.getByTestId('place-back-button').click();
  await page.getByRole('tab', { name: 'Map' }).click();
  await expect(page.getByTestId('trip-map-canvas')).toBeVisible();
  const pinned = await markerPoint(page);
  expect(pinned.latitude).toBeCloseTo(41.89021, 4);
  expect(pinned.longitude).toBeCloseTo(12.492231, 4);

  await page.reload();
  await page.getByRole('tab', { name: 'Timeline' }).click();
  await openPlace(page, 'Colosseum');
  await expect(page.getByTestId('place-coordinates')).toHaveText(COLOSSEUM);
});

test('edits a stop location and moves its pin', async ({ page }) => {
  await createTrip(page);
  await saveStop(page, 'Colosseum', COLOSSEUM);
  await openPlace(page, 'Colosseum');

  await page.getByTestId('edit-place-button').click();
  await expect(page.getByTestId('location-input')).toHaveValue(COLOSSEUM);
  await page.getByTestId('location-input').fill(PANTHEON);
  await page.getByTestId('save-button').click();

  await expect(page.getByTestId('place-coordinates')).toHaveText(PANTHEON);
  await page.getByTestId('place-back-button').click();
  await page.getByRole('tab', { name: 'Map' }).click();
  const pinned = await markerPoint(page);
  expect(pinned.latitude).toBeCloseTo(41.898611, 4);
  expect(pinned.longitude).toBeCloseTo(12.476872, 4);

  await page.reload();
  await page.getByRole('tab', { name: 'Timeline' }).click();
  await openPlace(page, 'Colosseum');
  await expect(page.getByTestId('place-coordinates')).toHaveText(PANTHEON);
});

test('clears a location and keeps the stop on the timeline without a pin', async ({ page }) => {
  await createTrip(page);
  await saveStop(page, 'Colosseum', COLOSSEUM);
  await openPlace(page, 'Colosseum');
  await page.getByTestId('edit-place-button').click();
  await page.getByTestId('clear-location').click();
  await expect(page.getByTestId('location-input')).toHaveValue('');
  await page.getByTestId('save-button').click();

  await expect(page.getByTestId('place-coordinates')).toHaveCount(0);
  await expect(page.getByTestId('place-location-map')).toHaveCount(0);
  await page.getByTestId('place-back-button').click();
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Colosseum' })).toBeVisible();

  await page.getByRole('tab', { name: 'Map' }).click();
  await expect(page.getByTestId('map-pin-list')).toContainText('Colosseum');
  await expect(page.getByTestId('map-marker')).toHaveCount(0);

  await page.reload();
  await expect(page.getByTestId('map-marker')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Timeline' }).click();
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Colosseum' })).toBeVisible();
  await openPlace(page, 'Colosseum');
  await expect(page.getByTestId('place-coordinates')).toHaveCount(0);
});

test('drops a pin from the location map', async ({ page }) => {
  await createTrip(page);
  await page.getByTestId('add-stop-fab').click();
  await page.getByTestId('place-name-input').fill('Somewhere in Rome');
  const picker = page.getByTestId('location-picker');
  await expect(picker).toHaveAttribute('data-ready', 'true', { timeout: 15000 });
  await picker.click();
  await expect(page.getByTestId('location-input')).toHaveValue(/^-?\d+\.\d+, -?\d+\.\d+$/);
  const saved = await page.getByTestId('location-input').inputValue();
  const [latitude, longitude] = saved.split(',').map((part) => Number(part.trim()));
  expect(latitude).toBeGreaterThan(41.5);
  expect(latitude).toBeLessThan(42.3);
  expect(longitude).toBeGreaterThan(12.1);
  expect(longitude).toBeLessThan(12.9);

  await page.getByTestId('save-button').click();
  await openPlace(page, 'Somewhere in Rome');
  await expect(page.getByTestId('place-coordinates')).toHaveText(saved);

  await page.getByTestId('place-back-button').click();
  await page.getByRole('tab', { name: 'Map' }).click();
  const pinned = await markerPoint(page);
  expect(pinned.latitude).toBeCloseTo(latitude, 4);
  expect(pinned.longitude).toBeCloseTo(longitude, 4);
});

test('keeps a stop with no location on the timeline and off the map', async ({ page }) => {
  await createTrip(page);
  await saveStop(page, 'Train note');
  await openPlace(page, 'Train note');
  await expect(page.getByTestId('place-coordinates')).toHaveCount(0);
  await page.getByTestId('place-back-button').click();

  await page.getByRole('tab', { name: 'Map' }).click();
  await expect(page.getByTestId('map-pin-list')).toContainText('Train note');
  await expect(page.getByTestId('map-marker')).toHaveCount(0);
});

test('does not save a stop when the location cannot be read', async ({ page }) => {
  await createTrip(page);
  await page.getByTestId('add-stop-fab').click();
  await page.getByTestId('place-name-input').fill('Mystery stop');
  await page.getByTestId('location-input').fill('beside the fountain');
  await page.getByTestId('save-button').click();

  await expect(page.getByTestId('location-error')).toBeVisible();
  await expect(page.getByText('New Stop', { exact: true })).toBeVisible();
  await page.getByText('Cancel', { exact: true }).click();
  await expect(page.getByTestId('timeline-place')).toHaveCount(0);
});
