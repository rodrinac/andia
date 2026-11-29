import { expect, test, type Page } from '@playwright/test';

test.use({ timezoneId: 'Europe/Rome' });

const TODAY = '2027-04-10';

async function createTrip(page: Page, place: string) {
  await page.clock.install({ time: new Date(`${TODAY}T10:00:00+02:00`) });
  await page.clock.resume();
  await page.goto('/');
  await page.getByPlaceholder('Rome').fill(place);
  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();
}

async function addStop(page: Page, name: string, date = TODAY) {
  await page.getByTestId('add-stop-fab').click();
  await page.getByTestId('place-name-input').fill(name);
  await page.getByTestId('date-input').fill(date);
  await page.getByTestId('save-button').click();
  await expect(page.getByTestId('timeline-place').filter({ hasText: name })).toBeVisible();
}

test('collapses and expands a timeline day section', async ({ page }) => {
  await createTrip(page, 'Rome');
  await page.getByTestId('edit-trip-button').click();
  await page.getByTestId('trip-dates-field').click();
  await page.getByTestId(`calendar-day-${TODAY}`).click();
  await page.getByTestId('calendar-day-2027-04-11').click();
  await page.getByTestId('calendar-done').click();
  await page.getByTestId('save-trip-button').click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();

  await addStop(page, 'Colosseum', TODAY);
  await addStop(page, 'Vatican', '2027-04-11');

  const day1Header = page.getByTestId('timeline-day-header-1');
  await expect(day1Header).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Colosseum' })).toBeVisible();
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Vatican' })).toBeVisible();

  await day1Header.click();
  await expect(day1Header).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Colosseum' })).toHaveCount(0);
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Vatican' })).toBeVisible();

  await day1Header.click();
  await expect(day1Header).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Colosseum' })).toBeVisible();
});

test('filters stops from the floating bottom bar on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await createTrip(page, 'Rome');
  await addStop(page, 'Colosseum');
  await addStop(page, 'Pantheon');
  await addStop(page, 'Trevi Fountain');

  await expect(page.getByTestId('timeline-bottom-bar')).toBeVisible();
  await expect(page.getByTestId('timeline-add-pill')).toBeVisible();

  await page.getByTestId('timeline-search-toggle').click();
  const input = page.getByTestId('timeline-search-input');
  await expect(input).toBeVisible();

  await input.fill('pan');
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Pantheon' })).toBeVisible();
  await expect(page.getByTestId('timeline-place').filter({ hasText: 'Colosseum' })).toHaveCount(0);
  await expect(
    page.getByTestId('timeline-place').filter({ hasText: 'Trevi Fountain' }),
  ).toHaveCount(0);

  await input.fill('nomatch');
  await expect(page.getByTestId('timeline-search-empty')).toBeVisible();

  await page.getByTestId('timeline-search-empty-clear').click();
  await expect(page.getByTestId('timeline-place')).toHaveCount(3);
  await expect(page.getByTestId('timeline-add-pill')).toBeVisible();
});
