import { test, expect, type Page } from '@playwright/test';

// Endless mode through the real UI (sandbox data; historical replay needs a CoinGecko key and is
// covered by unit tests and the live checks documented in BUILD_STATUS.md).
async function closeTutorial(page: Page) {
  await page.locator('.shell').first().waitFor();
  const btn = page.locator('#g-tutorial-close');
  if (await btn.isVisible().catch(() => false)) await btn.click();
}

test('Market City and Narrative Wars offer Endless; the term/turn limit disappears', async ({ page }) => {
  await page.goto('/mod/play/0');
  await closeTutorial(page);
  const length = page.locator('select').filter({ has: page.locator('option[value="endless"]') });
  await length.selectOption('endless');
  await closeTutorial(page);
  await expect(page.locator('#city-endless')).toHaveText(/Endless/);
  await expect(page.locator('#city-month')).toHaveText('0');
  for (let i = 0; i < 3; i++) { if (await page.locator('#city-event').count()) await page.locator('[data-choice="b"]').click(); await page.locator('#city-end').click(); }
  await expect(page.locator('#city-month')).not.toContainText('/');
  await expect(page.locator('.objectives')).toContainText('Endless:');

  await page.goto('/mod/play/2');
  await closeTutorial(page);
  await page.locator('select').filter({ has: page.locator('option[value="endless"]') }).selectOption('endless');
  await closeTutorial(page);
  await expect(page.getByRole('group', { name: 'Turn controls' })).toContainText('Endless');
  await expect(page.locator('.objectives')).toContainText('Endless: control all 12 territories');
});

test('Volatility offers an Endless course: endless messaging, a survival objective instead of a finish line, and the run starts', async ({ page }) => {
  await page.goto('/mod/play/1');
  await closeTutorial(page);
  await page.locator('select').filter({ has: page.locator('option[value="endless"]') }).selectOption('endless');
  await closeTutorial(page);
  await expect(page.locator('#arc-message')).toContainText('Endless course');
  await expect(page.locator('.objectives')).toContainText('market days cleared');
  // Segment-by-segment progression past many market days is covered by tests/unit/endless.test.ts.
  await page.locator('#arc-start').click();
  await page.waitForTimeout(1500);
  await expect(page.locator('#g-result')).toBeHidden();
});
