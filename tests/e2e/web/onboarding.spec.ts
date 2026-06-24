import { expect, test } from '@playwright/test';

test('shows first-run onboarding prompt', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('Where do You Wanna Go?')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create Trip' })).toBeVisible();
});
