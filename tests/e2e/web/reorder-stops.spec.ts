import { expect, test, type Page } from '@playwright/test';

test.use({ timezoneId: 'Europe/Rome' });

const TODAY = '2027-04-10';

/** Starts the clock on a known "today" (still ticking, so Animated keeps running). */
async function createTrip(page: Page) {
  await page.clock.install({ time: new Date(`${TODAY}T10:00:00+02:00`) });
  await page.clock.resume();
  await page.goto('/');
  await page.getByPlaceholder('Rome').fill('Rome');
  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();
}

async function addStop(page: Page, name: string, time?: string, date = TODAY) {
  await page.getByTestId('add-stop-fab').click();
  await page.getByTestId('place-name-input').fill(name);
  await page.getByTestId('date-input').fill(date);
  if (time) await page.getByTestId('start-time-input').fill(time);
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('timeline-place').filter({ hasText: name })).toBeVisible();
}

function timelineOrder(page: Page) {
  return page.getByTestId('timeline-place-title');
}

function stop(page: Page, name: string) {
  return page.getByTestId('timeline-stop').filter({ hasText: name });
}

/** Coffee and Gelato have no time; Colosseum (09:00) and Pantheon (15:00) do. */
async function planDay(page: Page) {
  await createTrip(page);
  await addStop(page, 'Coffee');
  await expect(page.getByTestId('reorder-toggle')).toHaveCount(0);
  await addStop(page, 'Colosseum', '09:00');
  await addStop(page, 'Gelato');
  await addStop(page, 'Pantheon', '15:00');
  await expect(timelineOrder(page)).toHaveText(['Coffee', 'Colosseum', 'Gelato', 'Pantheon']);
}

test('reorders stops within a day and keeps the order after a reload', async ({ page }) => {
  await planDay(page);
  await expect(stop(page, 'Coffee').getByTestId('next-stop-badge')).toBeVisible();

  await page.getByTestId('reorder-toggle').click();
  await expect(page.getByTestId('reorder-banner')).toBeVisible();
  await expect(page.getByTestId('add-stop-fab')).toHaveCount(0);
  await expect(page.getByTestId('mark-visited')).toHaveCount(0);

  await page.getByRole('button', { name: 'Move Gelato earlier' }).click();
  await expect(timelineOrder(page)).toHaveText(['Coffee', 'Gelato', 'Colosseum', 'Pantheon']);
  await page.getByRole('button', { name: 'Move Gelato earlier' }).click();
  await expect(timelineOrder(page)).toHaveText(['Gelato', 'Coffee', 'Colosseum', 'Pantheon']);
  await expect(page.getByRole('button', { name: 'Move Gelato earlier' })).toBeDisabled();

  await page.getByRole('button', { name: 'Move Coffee later' }).click();
  await expect(timelineOrder(page)).toHaveText(['Gelato', 'Colosseum', 'Coffee', 'Pantheon']);

  await page.getByTestId('reorder-done').click();
  await expect(page.getByTestId('reorder-banner')).toHaveCount(0);
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();
  await expect(stop(page, 'Gelato').getByTestId('next-stop-badge')).toBeVisible();

  await page.reload();
  await expect(timelineOrder(page)).toHaveText(['Gelato', 'Colosseum', 'Coffee', 'Pantheon']);
  await expect(stop(page, 'Gelato').getByTestId('next-stop-badge')).toBeVisible();

  await page.getByRole('tab', { name: 'Map' }).click();
  await expect(page.getByTestId('map-next-stop')).toContainText('Gelato');
});

test('only offers reordering when a day has two or more stops', async ({ page }) => {
  await createTrip(page);
  await page.getByTestId('edit-trip-button').click();
  await page.getByTestId('trip-dates-field').click();
  await page.getByTestId(`calendar-day-${TODAY}`).click();
  await page.getByTestId('calendar-day-2027-04-11').click();
  await page.getByTestId('calendar-done').click();
  await page.getByTestId('save-trip-button').click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();

  await addStop(page, 'Coffee');
  await addStop(page, 'Vatican', undefined, '2027-04-11');
  await expect(page.getByTestId('reorder-toggle')).toHaveCount(0);

  await addStop(page, 'Gelato');
  await expect(page.getByTestId('reorder-toggle')).toBeVisible();
});

test('keeps stops with different start times in time order', async ({ page }) => {
  await planDay(page);
  await page.getByTestId('reorder-toggle').click();

  // Colosseum (09:00) and Pantheon (15:00) are only separated by Gelato; move it out of the way.
  await page.getByRole('button', { name: 'Move Gelato earlier' }).click();
  await expect(timelineOrder(page)).toHaveText(['Coffee', 'Gelato', 'Colosseum', 'Pantheon']);

  await expect(page.getByRole('button', { name: 'Move Colosseum later' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Move Pantheon earlier' })).toBeDisabled();
  await expect(stop(page, 'Colosseum').getByTestId('reorder-time-hint')).toBeVisible();
  await expect(stop(page, 'Coffee').getByTestId('reorder-time-hint')).toHaveCount(0);
});

test('slots a new timed stop by its time without reshuffling the rest', async ({ page }) => {
  await planDay(page);

  await addStop(page, 'Lunch', '12:30');
  await expect(timelineOrder(page)).toHaveText([
    'Coffee',
    'Colosseum',
    'Gelato',
    'Lunch',
    'Pantheon',
  ]);

  // Untimed stops keep their slot, so Breakfast goes right before the first later stop.
  await addStop(page, 'Breakfast', '07:30');
  await expect(timelineOrder(page)).toHaveText([
    'Coffee',
    'Breakfast',
    'Colosseum',
    'Gelato',
    'Lunch',
    'Pantheon',
  ]);
});
