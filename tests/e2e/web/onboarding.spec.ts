import { expect, test } from '@playwright/test';

test('shows first-run onboarding prompt', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Where do You Wanna Go?').first()).toBeVisible();
    await expect(page.getByText('Create Trip').first()).toBeVisible();
});
