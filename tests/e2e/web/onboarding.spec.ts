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

test('keeps the onboarding glow soft and inside the content area', async ({ page }) => {
  for (const width of [375, 1280, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');

    const glow = page.getByTestId('onboarding-glow');
    const clip = page.getByTestId('onboarding-glow-clip');
    const topNav = page.getByRole('tablist');

    await expect(glow).toBeVisible();
    await expect(clip).toBeVisible();
    await expect(topNav).toBeVisible();

    const glowBox = await glow.boundingBox();
    const clipBox = await clip.boundingBox();
    const topNavBox = await topNav.boundingBox();

    expect(glowBox, `glow box at ${width}px`).not.toBeNull();
    expect(clipBox, `glow clip box at ${width}px`).not.toBeNull();
    expect(topNavBox, `top nav box at ${width}px`).not.toBeNull();
    if (!glowBox || !clipBox || !topNavBox) continue;

    const contentTop = topNavBox.y + topNavBox.height;
    expect(clipBox.y, `clip stays below the top nav at ${width}px`).toBeGreaterThanOrEqual(
      contentTop - 1,
    );
    expect(glowBox.y, `glow stays below the top nav at ${width}px`).toBeGreaterThanOrEqual(
      contentTop - 1,
    );
    expect(glowBox.x, `glow stays inside left edge at ${width}px`).toBeGreaterThanOrEqual(-1);
    expect(
      glowBox.x + glowBox.width,
      `glow stays inside the viewport at ${width}px`,
    ).toBeLessThanOrEqual(width + 1);
    expect(glowBox.height, `glow has height at ${width}px`).toBeGreaterThan(160);
    expect(glowBox.width / glowBox.height, `glow is not a wide band at ${width}px`).toBeLessThan(
      1.2,
    );

    if (width >= 1280) {
      expect(glowBox.width, `glow stays compact on wide screens at ${width}px`).toBeLessThan(
        width * 0.4,
      );
    }

    const paint = await glow.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        backgroundColor: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        borderRadius: style.borderTopLeftRadius,
        opacity: style.opacity,
      };
    });
    const clipOverflow = await clip.evaluate((el) => getComputedStyle(el).overflowX);

    expect(paint.backgroundImage, `radial wash at ${width}px`).toContain('radial-gradient');
    expect(paint.backgroundImage, `peach stops at ${width}px`).toContain('254, 100, 11');
    expect(paint.backgroundImage, `fade to clear at ${width}px`).toMatch(/,\s*0\)/);
    expect(paint.backgroundColor, `no solid peach fill at ${width}px`).toMatch(
      /rgba?\(0,\s*0,\s*0,\s*0\)|transparent/,
    );
    expect(paint.borderRadius, `no pill radius at ${width}px`).toBe('0px');
    expect(paint.opacity, `glow is not a flat tint at ${width}px`).toBe('1');
    expect(clipOverflow, `clip hides overflow at ${width}px`).toBe('hidden');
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

test('keeps map and album locked until the first trip exists', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Where do You Wanna Go?').first()).toBeVisible();

  const timeline = page.getByRole('tab', { name: 'Timeline' });
  const map = page.getByRole('tab', { name: 'Map' });
  const album = page.getByRole('tab', { name: 'Album' });

  await expect(timeline).toBeEnabled();
  await expect(map).toBeDisabled();
  await expect(album).toBeDisabled();
  await expect(map).toHaveAttribute('aria-disabled', 'true');
  await expect(album).toHaveAttribute('aria-disabled', 'true');

  await map.click({ force: true });
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('Where do You Wanna Go?').first()).toBeVisible();

  await album.click({ force: true });
  await expect(page).toHaveURL(/\/$/);

  await page.getByPlaceholder('Rome').fill('Rome');
  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();

  await expect(map).toBeEnabled();
  await expect(album).toBeEnabled();
  await expect(map).not.toHaveAttribute('aria-disabled');
  await expect(album).not.toHaveAttribute('aria-disabled');

  await map.click();
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.getByTestId('trip-map')).toBeVisible();
  await expect(page.getByTestId('map-region-label')).toHaveText('Rome');
});

test('can navigate to map and album tabs after trip creation', async ({ page }) => {
  await page.goto('/');
  await page.getByPlaceholder('Rome').fill('Rome');
  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();

  await page.getByRole('tab', { name: 'Map' }).click();
  await expect(page).toHaveURL(/\/map$/);
  await expect(page.getByTestId('trip-map')).toBeVisible();
  await expect(page.getByTestId('map-region-label')).toHaveText('Rome');

  await page.getByRole('tab', { name: 'Album' }).click();
  await expect(page).toHaveURL(/\/album$/);
  await expect(page.getByLabel('Photo library icon')).toBeVisible();
});

test('shows new stops on the trip calendar date in Rome', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-04-15T10:00:00+02:00') });
  await page.clock.resume();
  await page.goto('/');
  await page.getByPlaceholder('Rome').fill('Rome');
  await page.getByText('Create Trip', { exact: true }).click();
  await page.getByTestId('add-stop-fab').click();
  await page.getByTestId('place-name-input').fill('Colosseum');
  await page.getByTestId('save-button').click();

  await expect(page.getByText('Colosseum', { exact: true })).toBeVisible();
  await expect(page.getByText('Thursday, Apr 15')).toBeVisible();
});

test('creates a trip from a picked period and emoji, titled by the place', async ({ page }) => {
  await page.clock.install({ time: new Date('2027-04-15T10:00:00+02:00') });
  await page.clock.resume();
  await page.goto('/');
  await page.getByPlaceholder('Rome').fill('Rome');

  await expect(page.getByTestId('onboarding-dates-field')).toContainText('Thu, Apr 15');
  await page.getByTestId('onboarding-dates-field').click();
  await page.getByTestId('calendar-day-2027-04-15').click();
  await page.getByTestId('calendar-day-2027-04-18').click();
  await page.getByTestId('calendar-done').click();
  await expect(page.getByTestId('onboarding-dates-field')).toContainText(
    'Thu, Apr 15 – Sun, Apr 18',
  );

  await page.getByTestId('onboarding-emoji-field').click();
  await expect(page.getByTestId('emoji-picker')).toBeVisible();
  await page.getByTestId('emoji-option-🍕').click();
  await expect(page.getByTestId('emoji-picker')).toHaveCount(0);
  await expect(page.getByTestId('onboarding-emoji-field')).toHaveText('🍕');

  await page.getByText('Create Trip', { exact: true }).click();
  await expect(page.getByTestId('add-stop-fab')).toBeVisible();
  await expect(page.getByText('Rome', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('🍕 Rome')).toHaveCount(0);
  await expect(page.getByText('🍕', { exact: true })).toBeVisible();
  await expect(page.getByText(/Rome · 4 days · 0 stops/)).toBeVisible();
});
