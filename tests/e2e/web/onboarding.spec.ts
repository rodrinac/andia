import { expect, test } from '@playwright/test';

test.use({ timezoneId: 'Europe/Rome' });

test('shows first-run onboarding prompt', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Where do You Wanna Go?').first()).toBeVisible();
  await expect(page.getByText('Create Trip', { exact: true })).toBeVisible();
});

test('create trip and verify trip state persists', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('Rome').fill('Rome');
  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();
  await expect(page.getByText('Rome', { exact: true }).first()).toBeVisible();

  await page.reload();

  await expect(page.getByTestId('add-stop-fab')).toBeVisible();
  await expect(page.getByText('Rome', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Create Trip', { exact: true })).toHaveCount(0);
});

test('can navigate to map and album tabs after trip creation', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('Rome').fill('Rome');
  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();

  await page.getByRole('tab', { name: 'Map' }).click();
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.getByText('Coming in the next milestone ✨')).toBeVisible();

  await page.getByRole('tab', { name: 'Album' }).click();
  await expect(page).toHaveURL(/\/album$/);
  await expect(page.getByLabel('Photo library icon')).toBeVisible();
});

test('shows new stops on the trip calendar date in Rome', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('Rome').fill('Rome');
  await page.getByPlaceholder('now').fill('2027-04-15');
  await page.getByText('Create Trip', { exact: true }).click();
  await page.getByTestId('add-stop-fab').click();
  await page.getByTestId('place-name-input').fill('Colosseum');
  await page.getByTestId('save-button').click();

  await expect(page.getByText('Colosseum', { exact: true })).toBeVisible();
  await expect(page.getByText('Thursday, Apr 15')).toBeVisible();
});
