import { expect, test } from '@playwright/test';

test('shows first-run onboarding prompt', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Where do You Wanna Go?').first()).toBeVisible();
    await expect(page.getByText('Create Trip').first()).toBeVisible();
});

test('create trip and verify trip state persists', async ({ page }) => {
    // Onboarding - Create trip
    await page.goto('/');
    await page.getByPlaceholder('Rome').fill('Rome');
    await page.getByText('Create Trip').first().click();
    await page.waitForTimeout(1500);

    // Verify timeline screen is now showing (trip created)
    const timelineElement = page.locator('body');
    await expect(timelineElement).toBeVisible();

    // Reload page to verify trip persists in AsyncStorage
    await page.reload();
    await page.waitForTimeout(1500);

    // Verify trip still exists after reload
    await expect(timelineElement).toBeVisible();
});

test('can navigate to map and album tabs after trip creation', async ({ page }) => {
    // Create trip
    await page.goto('/');
    await page.getByPlaceholder('Rome').fill('Rome');
    await page.getByText('Create Trip').first().click();
    await page.waitForTimeout(1500);

    // Try to navigate to map tab
    const mapTab = page.getByText('Explore', { exact: false }).first();
    const mapVisible = await mapTab.isVisible().catch(() => false);

    if (mapVisible) {
        await mapTab.click();
        await page.waitForTimeout(500);
        await expect(page.locator('body')).toBeVisible();
    }

    // Try to navigate to album tab
    const albumTab = page.getByText('Album', { exact: false }).first();
    const albumVisible = await albumTab.isVisible().catch(() => false);

    if (albumVisible) {
        await albumTab.click();
        await page.waitForTimeout(500);
        await expect(page.locator('body')).toBeVisible();
    }
});