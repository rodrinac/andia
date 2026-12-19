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
  await expect(page.getByTestId('timeline-place').filter({ hasText: name })).toBeVisible();
}

async function openPlace(page: Page, name: string) {
  await page.getByTestId('timeline-place').filter({ hasText: name }).click();
  await expect(page.getByTestId('place-title')).toHaveText(name);
  await expect(page.getByTestId('edit-place-button')).toBeVisible();
}

test('edits a stop from its page and keeps the change on the timeline', async ({ page }) => {
  await createTrip(page, 'Rome', '2027-04-10');
  await addStop(page, 'Colosseum', '2027-04-10');
  await openPlace(page, 'Colosseum');

  await page.getByTestId('edit-place-button').click();
  await expect(page.getByText('Edit Stop', { exact: true })).toBeVisible();
  await expect(page.getByTestId('place-name-input')).toHaveValue('Colosseum');
  await expect(page.getByTestId('date-input')).toHaveValue('2027-04-10');

  await page.getByTestId('place-name-input').fill('Roman Forum');
  await page.getByText('Food & Drink', { exact: true }).click();
  await page.getByTestId('start-time-input').fill('0930');
  await page.getByPlaceholder('Another city').fill('Naples');
  await page
    .getByPlaceholder('Any details, reminders, or descriptions...')
    .fill('Go early for shorter lines');
  await page.getByTestId('save-button').click();

  await expect(page.getByTestId('place-title')).toHaveText('Roman Forum');
  await expect(page.getByTestId('place-notes')).toHaveText('Go early for shorter lines');

  await page.getByTestId('place-back-button').click();
  const updated = page.getByTestId('timeline-place').filter({ hasText: 'Roman Forum' });
  await expect(updated).toBeVisible();
  await expect(updated).toContainText('09:30');
  await expect(updated).toContainText('Go early for shorter lines');
  await expect(updated).toContainText('Naples');
  await expect(updated).toContainText('Food & Drink');
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Colosseum' })).toHaveCount(0);
  await expect(page.getByText(/1 stop$/)).toBeVisible();

  await page.reload();
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Roman Forum' })).toContainText(
    'Go early for shorter lines',
  );
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Colosseum' })).toHaveCount(0);
});

test('deletes a stop after confirm and returns to the timeline', async ({ page }) => {
  await createTrip(page, 'Rome', '2027-04-10');
  await addStop(page, 'Colosseum', '2027-04-10');
  await addStop(page, 'Pantheon', '2027-04-10');
  await openPlace(page, 'Colosseum');

  const dialogMessage = new Promise<string>((resolve) => {
    page.once('dialog', async (dialog) => {
      const message = dialog.message();
      await dialog.accept();
      resolve(message);
    });
  });
  await page.getByTestId('delete-place-button').click();
  expect(await dialogMessage).toContain('Remove "Colosseum" from the timeline?');

  await expect(page.getByTestId('add-stop-fab')).toBeVisible();
  await expect(page.getByTestId('place-title')).toHaveCount(0);
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Colosseum' })).toHaveCount(0);
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Pantheon' })).toBeVisible();
  await expect(page.getByText(/1 stop$/)).toBeVisible();

  await page.reload();
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Colosseum' })).toHaveCount(0);
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Pantheon' })).toBeVisible();
});

test('keeps the stop when delete is cancelled', async ({ page }) => {
  await createTrip(page, 'Rome', '2027-04-10');
  await addStop(page, 'Colosseum', '2027-04-10');
  await openPlace(page, 'Colosseum');

  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByTestId('delete-place-button').click();

  await expect(page.getByTestId('place-title')).toHaveText('Colosseum');
  await page.getByTestId('place-back-button').click();
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Colosseum' })).toBeVisible();
  await expect(page.getByText(/1 stop$/)).toBeVisible();
});

test('offers the trip destination, not Italian cities, when adding a stop', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('brand-tagline')).toHaveText('Your trip companion');
  await page.getByPlaceholder('Rome').fill('Lisbon');
  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();

  await page.getByTestId('add-stop-fab').click();
  await expect(page.getByText('New Stop', { exact: true })).toBeVisible();
  await expect(page.getByText('Naples', { exact: true })).toHaveCount(0);
  await expect(page.getByPlaceholder('Another city')).toBeVisible();
});
