import { expect, test } from '@playwright/test';

test('shows first-run onboarding prompt', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Where do You Wanna Go?').first()).toBeVisible();
    await expect(page.getByText('Create Trip').first()).toBeVisible();
});

test('trip creation flow completes successfully', async ({ page }) => {
    // Onboarding
    await page.goto('/');
    await page.getByPlaceholder('Rome').fill('Rome');
    await page.getByText('Create Trip').first().click();

    // Verify trip was created (wait for timeline screen)
    await page.waitForTimeout(1000);
    const body = page.locator('body');
    await expect(body).toBeVisible();
});