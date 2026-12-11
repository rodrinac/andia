import { expect, test, type Locator, type Page } from '@playwright/test';

test.use({ timezoneId: 'Europe/Rome' });

/**
 * Desktop and phone-sized web viewports. These are the sizes where the
 * onboarding wordmark previously sat on top of the card.
 */
const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'mobile', width: 375, height: 812 },
] as const;

type Box = { x: number; y: number; width: number; height: number };

function boxesIntersect(a: Box, b: Box) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

async function boxOf(locator: Locator, label: string) {
  await expect(locator, label).toBeVisible();
  const box = await locator.boundingBox();
  expect(box, `${label} bounding box`).not.toBeNull();
  if (!box) {
    throw new Error(`${label} bounding box was empty`);
  }
  return box;
}

async function waitForOnboardingFonts(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([
      document.fonts.load("500 14px 'Outfit'"),
      document.fonts.load("600 30px 'Fraunces'"),
      document.fonts.load("700 64px 'Outfit'"),
    ]);
  });
}

for (const viewport of viewports) {
  test(`onboarding layout at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    const externalFontRequests: string[] = [];
    const localFontResponses: { url: string; status: number }[] = [];

    page.on('request', (request) => {
      const url = request.url();
      if (url.includes('fonts.googleapis.com') || url.includes('fonts.gstatic.com')) {
        externalFontRequests.push(url);
      }
    });

    page.on('response', (response) => {
      const url = response.url();
      if (new URL(url).pathname.startsWith('/fonts/')) {
        localFontResponses.push({ url, status: response.status() });
      }
    });

    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto('/');
    await expect(page.getByText('Where do You Wanna Go?').first()).toBeVisible();
    await waitForOnboardingFonts(page);

    expect(externalFontRequests).toEqual([]);
    expect(localFontResponses.length).toBeGreaterThan(0);
    for (const fontResponse of localFontResponses) {
      expect(fontResponse.status, `local font status for ${fontResponse.url}`).toBe(200);
    }

    const wordmarkBox = await boxOf(page.getByTestId('andia-wordmark'), 'wordmark');
    const cardBox = await boxOf(page.getByTestId('onboarding-card'), 'onboarding card');

    expect(
      boxesIntersect(wordmarkBox, cardBox),
      `wordmark overlaps the onboarding card at ${viewport.width}x${viewport.height} ` +
        `(wordmark y=${wordmarkBox.y} h=${wordmarkBox.height}, card y=${cardBox.y} h=${cardBox.height})`,
    ).toBe(false);

    await expect(page).toHaveScreenshot(`onboarding-${viewport.name}.png`, {
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
    });
  });
}
