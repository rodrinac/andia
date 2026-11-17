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

async function addStop(page: Page, name: string, date: string) {
  await page.getByTestId('add-stop-fab').click();
  await page.getByTestId('place-name-input').fill(name);
  await page.getByTestId('date-input').fill(date);
  await page.getByTestId('save-button').click();
  await expect(page.getByText(name, { exact: true })).toBeAttached();
}

async function openEditTrip(page: Page) {
  await page.getByTestId('edit-trip-button').click();
  await expect(page.getByText('Edit Trip', { exact: true })).toBeVisible();
}

async function pickRange(page: Page, field: string, start: string, end: string) {
  await page.getByTestId(field).click();
  await page.getByTestId(`calendar-day-${start}`).click();
  await page.getByTestId(`calendar-day-${end}`).click();
  await page.getByTestId('calendar-done').click();
}

test('turns a one-day trip into a multi-day trip', async ({ page }) => {
  await createTrip(page, 'Rome', '2027-04-10');
  await addStop(page, 'Colosseum', '2027-04-10');
  await expect(page.getByText('Day 1', { exact: true })).toBeVisible();
  await expect(page.getByText('Day 2', { exact: true })).toHaveCount(0);

  await openEditTrip(page);
  await expect(page.getByTestId('trip-title-input')).toHaveValue('Rome');
  await expect(page.getByTestId('trip-dates-field')).toContainText('Sat, Apr 10');
  await expect(page.getByTestId('trip-dates-field')).toContainText('1 day');

  await page.getByTestId('trip-title-input').fill('Italy in April');
  await page.getByTestId('trip-emoji-field').click();
  await page.getByTestId('emoji-option-🇮🇹').click();
  await expect(page.getByTestId('trip-emoji-field')).toHaveText('🇮🇹');
  await page.getByTestId('trip-destination-input').fill('Naples');
  await page.getByTestId('add-destination-button').click();
  await pickRange(page, 'trip-dates-field', '2027-04-10', '2027-04-14');
  await expect(page.getByTestId('trip-dates-field')).toContainText('Sat, Apr 10 – Wed, Apr 14');
  await expect(page.getByTestId('trip-dates-field')).toContainText('5 days');
  await page.getByTestId('save-trip-button').click();

  await expect(page.getByTestId('add-stop-fab')).toBeVisible();
  await expect(page.getByText('Italy in April', { exact: true })).toBeVisible();
  await expect(page.getByText('🇮🇹', { exact: true })).toBeVisible();
  await expect(page.getByText(/Rome · Naples · 5 days/)).toBeVisible();
  await expect(page.getByText('Day 5', { exact: true })).toBeAttached();
  await expect(page.getByText('Day 6', { exact: true })).toHaveCount(0);

  await page.reload();
  await expect(page.getByText('Italy in April', { exact: true })).toBeVisible();
  await expect(page.getByText(/Rome · Naples · 5 days/)).toBeVisible();
});

test('restarts the range when the second tap is before the first', async ({ page }) => {
  await createTrip(page, 'Rome', '2027-04-10');
  await openEditTrip(page);

  await page.getByTestId('trip-dates-field').click();
  await expect(page.getByTestId('calendar-month-label')).toHaveText('April 2027');
  await page.getByTestId('calendar-day-2027-04-10').click();
  await expect(page.getByText('Now pick the last day')).toBeVisible();
  await page.getByTestId('calendar-day-2027-04-08').click();
  await expect(page.getByTestId('date-range-summary')).toHaveText('Thu, Apr 8 · 1 day');
  await page.getByTestId('calendar-next-month').click();
  await expect(page.getByTestId('calendar-month-label')).toHaveText('May 2027');
  await page.getByTestId('calendar-day-2027-05-02').click();
  await expect(page.getByTestId('date-range-summary')).toHaveText(
    'Thu, Apr 8 – Sun, May 2 · 25 days',
  );

  await page.getByText('Cancel', { exact: true }).last().click();
  await expect(page.getByTestId('trip-dates-field')).toContainText('Sat, Apr 10');
});

test('keeps Done disabled until the range has an end day', async ({ page }) => {
  await createTrip(page, 'Rome', '2027-04-10');
  await openEditTrip(page);

  await page.getByTestId('trip-dates-field').click();
  await expect(page.getByTestId('calendar-done')).toBeEnabled();
  await page.getByTestId('calendar-day-2027-04-12').click();
  await expect(page.getByTestId('calendar-done')).toBeDisabled();
  await expect(page.getByTestId('date-range-hint')).toBeVisible();

  await page.getByTestId('calendar-day-2027-04-12').click();
  await expect(page.getByTestId('calendar-done')).toBeEnabled();
  await expect(page.getByTestId('date-range-hint')).toHaveCount(0);
  await expect(page.getByTestId('date-range-summary')).toHaveText('Mon, Apr 12 · 1 day');
  await page.getByTestId('calendar-done').click();
  await expect(page.getByTestId('trip-dates-field')).toContainText('Mon, Apr 12');
});

test('keeps a pasted multi-part emoji whole', async ({ page }) => {
  await createTrip(page, 'Rome', '2027-04-10');
  await openEditTrip(page);

  await page.getByTestId('trip-emoji-field').click();
  await page.getByTestId('emoji-custom-input').fill('👨‍👩‍👧‍👦 family trip');
  await page.getByTestId('emoji-custom-use').click();
  await expect(page.getByTestId('trip-emoji-field')).toHaveText('👨‍👩‍👧‍👦');

  await page.getByTestId('trip-emoji-field').click();
  await page.getByTestId('emoji-custom-input').fill('👍🏽👍');
  await page.getByTestId('emoji-custom-use').click();
  await expect(page.getByTestId('trip-emoji-field')).toHaveText('👍🏽');
});

test('requires a title', async ({ page }) => {
  await createTrip(page, 'Rome', '2027-04-10');
  await openEditTrip(page);

  await page.getByTestId('trip-title-input').fill('');
  await page.getByTestId('save-trip-button').click();
  await expect(page.getByTestId('edit-trip-error')).toContainText('Give this trip a name first.');
  await expect(page.getByText('Edit Trip', { exact: true })).toBeVisible();
});

test('warns when stops would fall outside the new dates', async ({ page }) => {
  await createTrip(page, 'Rome', '2027-04-10');

  await openEditTrip(page);
  await pickRange(page, 'trip-dates-field', '2027-04-10', '2027-04-14');
  await page.getByTestId('save-trip-button').click();
  await expect(page.getByText('Rome · 5 days · 0 stops')).toBeVisible();

  await addStop(page, 'Pompeii', '2027-04-14');

  await openEditTrip(page);
  await expect(page.getByTestId('edit-trip-outside-warning')).toHaveCount(0);
  await pickRange(page, 'trip-dates-field', '2027-04-10', '2027-04-12');
  await expect(page.getByTestId('edit-trip-outside-warning')).toContainText(
    '1 stop falls outside these dates',
  );

  await pickRange(page, 'trip-dates-field', '2027-04-10', '2027-04-14');
  await expect(page.getByTestId('edit-trip-outside-warning')).toHaveCount(0);
});
