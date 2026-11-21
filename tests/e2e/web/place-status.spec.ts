import { expect, test, type Page } from '@playwright/test';

test.use({ timezoneId: 'Europe/Rome' });

/** Starts the clock on a known "today" (still ticking, so Animated keeps running). */
async function createTrip(page: Page, place: string, today: string) {
  await page.clock.install({ time: new Date(`${today}T10:00:00+02:00`) });
  await page.clock.resume();
  await page.goto('/');
  await page.getByPlaceholder('Rome').fill(place);
  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();
}

async function extendTrip(page: Page, start: string, end: string) {
  await page.getByTestId('edit-trip-button').click();
  await expect(page.getByText('Edit Trip', { exact: true })).toBeVisible();
  await page.getByTestId('trip-dates-field').click();
  await page.getByTestId(`calendar-day-${start}`).click();
  await page.getByTestId(`calendar-day-${end}`).click();
  await page.getByTestId('calendar-done').click();
  await page.getByTestId('save-trip-button').click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();
}

async function addStop(page: Page, name: string, date: string, time?: string) {
  await page.getByTestId('add-stop-fab').click();
  await page.getByTestId('place-name-input').fill(name);
  await page.getByTestId('date-input').fill(date);
  if (time) await page.getByTestId('start-time-input').fill(time);
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('timeline-place').filter({ hasText: name })).toBeVisible();
}

function stop(page: Page, name: string) {
  return page.getByTestId('timeline-stop').filter({ hasText: name });
}

test('moves the next-stop highlight when a stop is visited or skipped', async ({ page }) => {
  await createTrip(page, 'Rome', '2027-04-10');
  await extendTrip(page, '2027-04-09', '2027-04-11');

  // Yesterday stays planned. Today has a later time added first, so sequence
  // alone would point at Colosseum — the highlight should follow the clock.
  await addStop(page, 'Capitoline', '2027-04-09');
  await addStop(page, 'Colosseum', '2027-04-10', '1500');
  await addStop(page, 'Pantheon', '2027-04-10', '0900');
  await addStop(page, 'Trattoria', '2027-04-11', '1300');

  await expect(stop(page, 'Pantheon').getByTestId('next-stop-badge')).toBeVisible();
  await expect(stop(page, 'Capitoline').getByTestId('next-stop-badge')).toHaveCount(0);
  await expect(stop(page, 'Colosseum').getByTestId('next-stop-badge')).toHaveCount(0);
  await expect(stop(page, 'Trattoria').getByTestId('next-stop-badge')).toHaveCount(0);

  await page.getByRole('tab', { name: 'Map' }).click();
  await expect(page.getByTestId('map-next-stop')).toContainText('Pantheon');
  await expect(page.getByTestId('map-next-stop')).toContainText('09:00');
  await page.getByRole('tab', { name: 'Timeline' }).click();

  await stop(page, 'Pantheon').getByTestId('mark-visited').click();
  await expect(page.getByTestId('place-title')).toHaveCount(0);
  await expect(stop(page, 'Pantheon').getByTestId('place-status')).toHaveText('Visited');
  await expect(stop(page, 'Pantheon').getByTestId('next-stop-badge')).toHaveCount(0);
  await expect(stop(page, 'Colosseum').getByTestId('next-stop-badge')).toBeVisible();
  await expect(stop(page, 'Capitoline').getByTestId('next-stop-badge')).toHaveCount(0);

  await stop(page, 'Colosseum').getByTestId('timeline-place').click();
  const placeScreen = page.getByTestId('place-screen');
  await expect(placeScreen.getByTestId('place-title')).toHaveText('Colosseum');
  await expect(placeScreen.getByTestId('next-stop-badge')).toBeVisible();
  await placeScreen.getByTestId('mark-skipped').click();
  await expect(placeScreen.getByTestId('next-stop-badge')).toHaveCount(0);
  await page.getByTestId('place-back-button').click();

  await expect(stop(page, 'Colosseum').getByTestId('place-status')).toHaveText('Skipped');
  await expect(stop(page, 'Colosseum').getByTestId('timeline-place-title')).toHaveCSS(
    'text-decoration-line',
    'line-through',
  );
  await expect(stop(page, 'Trattoria').getByTestId('next-stop-badge')).toBeVisible();
  await expect(stop(page, 'Capitoline').getByTestId('next-stop-badge')).toHaveCount(0);

  await page.getByRole('tab', { name: 'Map' }).click();
  await expect(page.getByTestId('map-next-stop')).toContainText('Trattoria');
  await page.getByRole('tab', { name: 'Timeline' }).click();

  await stop(page, 'Trattoria').getByTestId('mark-visited').click();
  await expect(page.getByTestId('next-stop-badge')).toHaveCount(0);

  await page.reload();
  await expect(stop(page, 'Pantheon').getByTestId('place-status')).toHaveText('Visited');
  await expect(stop(page, 'Colosseum').getByTestId('place-status')).toHaveText('Skipped');
  await expect(stop(page, 'Trattoria').getByTestId('place-status')).toHaveText('Visited');
  await expect(page.getByTestId('next-stop-badge')).toHaveCount(0);

  await stop(page, 'Pantheon').getByTestId('mark-visited').click();
  await expect(stop(page, 'Pantheon').getByTestId('place-status')).toHaveCount(0);
  await expect(stop(page, 'Pantheon').getByTestId('next-stop-badge')).toBeVisible();
  await expect(stop(page, 'Capitoline').getByTestId('next-stop-badge')).toHaveCount(0);
});
