import { expect, test } from '@playwright/test';

test.use({ timezoneId: 'Europe/Rome' });

test('shows first-run onboarding prompt', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Where do You Wanna Go?').first()).toBeVisible();
  await expect(page.getByText('Create Trip', { exact: true })).toBeVisible();
});

test('keeps the wordmark and tagline above the onboarding card', async ({ page }) => {
  for (const width of [375, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');

    const wordmark = page.getByTestId('andia-wordmark');
    const tagline = page.getByTestId('brand-tagline');
    const card = page.getByTestId('onboarding-card');

    await expect(wordmark).toBeVisible();
    await expect(tagline).toBeVisible();
    await expect(card).toBeVisible();

    const wordmarkBox = await wordmark.boundingBox();
    const taglineBox = await tagline.boundingBox();
    const cardBox = await card.boundingBox();

    expect(wordmarkBox, `wordmark box at ${width}px`).not.toBeNull();
    expect(taglineBox, `tagline box at ${width}px`).not.toBeNull();
    expect(cardBox, `card box at ${width}px`).not.toBeNull();
    if (!wordmarkBox || !taglineBox || !cardBox) continue;

    expect(wordmarkBox.height, `wordmark height at ${width}px`).toBeGreaterThan(40);
    expect(taglineBox.y, `tagline below wordmark at ${width}px`).toBeGreaterThanOrEqual(
      wordmarkBox.y + wordmarkBox.height - 1,
    );
    expect(cardBox.y, `card below tagline at ${width}px`).toBeGreaterThanOrEqual(
      taglineBox.y + taglineBox.height - 1,
    );
  }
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
