import { test, expect, devices, type Page } from '@playwright/test';

// Mobile layouts and touch play (Pixel 7 profile on Chromium), plus interrupted-session recovery.
test.use({ ...devices['Pixel 7'] });

async function noOverflow(page: Page) {
  const [sw, iw] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  expect(sw, 'no horizontal scroll').toBeLessThanOrEqual(iw);
}
async function closeTutorial(page: Page) {
  await page.locator('.shell').first().waitFor();
  const btn = page.locator('#g-tutorial-close');
  if (await btn.isVisible().catch(() => false)) await btn.tap();
}

test('mobile landing: rail hidden, tab bar navigation, live scenario demo responds to taps', async ({ page }) => {
  await page.goto('/mod');
  await expect(page.getByRole('heading', { name: /The market is your game engine/ })).toBeVisible();
  await expect(page.locator('.rail')).toBeHidden();
  await expect(page.locator('.tabbar')).toBeVisible();
  await expect(page.locator('#signal')).toHaveAttribute('data-ready', 'normal');
  await page.locator('[data-scn="storm"]').tap();
  await page.locator('[data-scn="quiet"]').tap(); // rapid switching: the last choice must win
  await expect(page.locator('#signal')).toHaveAttribute('data-ready', 'quiet');
  const quiet = Number(await page.locator('#sig-out').innerText());
  await page.locator('[data-scn="storm"]').tap();
  await expect(page.locator('#signal')).toHaveAttribute('data-ready', 'storm');
  expect(Number(await page.locator('#sig-out').innerText())).toBeGreaterThan(quiet);
  await noOverflow(page);
  await page.locator('.tabbar a', { hasText: 'Studio' }).tap();
  await expect(page.locator('.studio-mobile-note')).toBeVisible();
  await noOverflow(page);
  await page.locator('.tabbar a', { hasText: 'Market' }).tap();
  await expect(page).toHaveURL(/\/mod\/market$/);
  await noOverflow(page);
});

test('mobile play: Market City by touch, Volatility hold controls, Narrative Wars territory taps', async ({ page }) => {
  await page.goto('/mod/play/0');
  await closeTutorial(page);
  const before = Number(await page.locator('#city-credits').innerText());
  await page.locator('[data-build="residential"]').tap();
  await expect(page.locator('#city-credits')).not.toHaveText(String(before));
  await page.locator('#city-end').tap();
  await expect(page.locator('#city-month')).toContainText('1');
  await noOverflow(page);

  await page.goto('/mod/play/1');
  await closeTutorial(page);
  await page.locator('#arc-start').tap();
  const hold = page.locator('.hold[data-dir="1"]');
  const box = (await hold.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator('#arc-score')).not.toHaveText('0', { timeout: 10_000 });
  await noOverflow(page);

  await page.goto('/mod/play/2');
  await closeTutorial(page);
  await expect(page.locator('#wars-selected h3')).toHaveText('Genesis Plateau');
  // A map tap inspects a territory. An explicit attack button spends the order.
  const target = page.locator('[data-territory="1"]');
  const label = await target.getAttribute('aria-label');
  await target.tap();
  await expect(page.locator('#wars-inspected')).toContainText('Hashwood');
  await expect(page.locator('[data-territory="1"]')).toHaveAttribute('aria-label', label!);
  await expect(page.locator('#wars-orders')).toHaveText('4');
  await page.locator('[data-attack="1"]').tap();
  await expect(page.locator('#wars-orders')).toHaveText('3');
  await noOverflow(page);
});

test('interrupted session: a reload mid-game offers the autosave and restores the exact state', async ({ page }) => {
  await page.goto('/mod/play/0');
  await closeTutorial(page);
  await page.locator('[data-build="factory"]').tap();
  for (let i = 0; i < 3; i++) { if (await page.locator('#city-event').count()) await page.locator('[data-choice="a"]').tap(); await page.locator('#city-end').tap(); }
  const month = await page.locator('#city-month').innerText();
  const credits = await page.locator('#city-credits').innerText();
  await page.reload(); // no manual save: the tab was "interrupted"
  await closeTutorial(page);
  await expect(page.locator('#g-resume')).toBeVisible();
  await page.locator('#g-resume').tap();
  await expect(page.locator('#city-month')).toHaveText(month);
  await expect(page.locator('#city-credits')).toHaveText(credits);
});

test('mobile game details and discovery cards keep artwork above text', async ({ page }) => {
  await page.goto('/mod');
  const card = page.locator('.flagship').first();
  const art = (await card.locator('.cover').boundingBox())!, title = (await card.locator('h3').boundingBox())!;
  expect(title.y).toBeGreaterThan(art.y + art.height - 1);
  await noOverflow(page);
});
