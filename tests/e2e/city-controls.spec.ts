import { test, expect, type Page } from '@playwright/test';

async function openCity(page: Page) {
  await page.goto('/mod/play/0');
  await page.locator('.shell').waitFor();
  const tutorial = page.locator('#g-tutorial-close');
  if (await tutorial.isVisible()) await tutorial.click();
}
const credits = async (page: Page) => Number(await page.locator('#city-credits').innerText());

test('City building controls explain locks, retain focus, and reset capacity with the month shortcut', async ({ page }) => {
  await openCity(page);
  await expect(page.locator('[data-build="solar"]')).toBeDisabled();
  await expect(page.locator('#city-build-note-solar')).toContainText('Solar');
  const factory = page.locator('[data-build="factory"]');
  const before = await credits(page);
  await factory.focus();
  await factory.press('Enter');
  expect(await credits(page)).toBe(before - 70);
  await expect(factory).toBeFocused();
  await expect(page.locator('#city-feedback')).toContainText('Built factory');
  for (let i = 0; i < 6 && await factory.isEnabled(); i++) await factory.press('Enter');
  await expect(factory).toBeDisabled();
  await expect(page.locator('#city-build-note-factory')).toContainText('Construction capacity reached');
  await expect(page.locator('[data-city-building="factory"]')).toBeFocused();
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('#city-month')).toHaveText('1/30');
  if (await page.locator('#city-event').count()) {
    await expect(page.locator('[data-choice="a"]')).toBeFocused();
    await expect(page.locator('#city-end')).toBeDisabled();
    await page.locator('[data-choice="b"]').click();
    await expect(page.locator('#city-end')).toBeFocused();
  }
  await expect(factory).toBeEnabled();
});

test('City demolition requires confirmation and supports cancel and Escape without spending an action', async ({ page }) => {
  await openCity(page);
  const before = await credits(page);
  const remove = page.locator('[data-demolish="factory"]');
  await remove.click();
  await expect(page.locator('[data-city-cancel="factory"]')).toBeFocused();
  expect(await credits(page)).toBe(before);
  await page.keyboard.press('Escape');
  await expect(remove).toBeFocused();
  await expect(page.locator('[data-city-confirm]')).toHaveCount(0);
  await remove.click();
  await page.locator('[data-city-cancel="factory"]').click();
  expect(await credits(page)).toBe(before);
  await remove.click();
  await page.locator('[data-city-confirm="factory"]').click();
  expect(await credits(page)).toBe(before + 18);
  await expect(page.locator('[data-city-building="factory"] header')).toContainText('0 built');
  await expect(page.locator('[data-city-building="factory"]')).toBeFocused();
});

test('City events focus the decision and block turn advancement until resolved', async ({ page, request }) => {
  const { templates } = await import('../../src/spec/templates.ts');
  const { cityGame } = await import('../../src/game/games/city.ts');
  const { completeParams } = await import('../../src/game/runtime/session.ts');
  let id = '', months = 0;
  for (let candidate = 0; candidate < 12 && !id; candidate++) {
    const response = await request.post('/api/challenges', { data: { spec: templates[0], mode: { mode: 'sandbox', scenario: 'quiet', seed: 7 }, play: { difficulty: 'easy', options: {} } } });
    const challenge = await response.json();
    let state = cityGame.init({ params: completeParams(cityGame, challenge.params).params!, seed: challenge.seed, difficulty: 'easy', options: {} });
    for (let n = 1; n <= 10 && state.status.phase === 'playing'; n++) {
      state = cityGame.step(state, { type: 'end' });
      if (state.pending) { id = challenge.id; months = n; break; }
    }
  }
  expect(id, 'seeded run with a decision').not.toBe('');
  await page.goto(`/mod/c/${id}`);
  await page.locator('.shell').waitFor();
  const tutorial = page.locator('#g-tutorial-close');
  if (await tutorial.isVisible()) await tutorial.click();
  for (let n = 0; n < months; n++) await page.locator('#city-end').click();
  await expect(page.locator('[data-choice="a"]')).toBeFocused();
  await expect(page.locator('#city-end')).toBeDisabled();
  const month = await page.locator('#city-month').innerText();
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('#city-month')).toHaveText(month);
  await page.locator('[data-choice="b"]').click();
  await expect(page.locator('#city-event')).toHaveCount(0);
  await expect(page.locator('#city-end')).toBeFocused();
  await expect(page.locator('#city-end')).toBeEnabled();
});

test.describe('City touch controls', () => {
  test.use({ hasTouch: true });

test('City section navigation and touch controls fit a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openCity(page);
  await page.locator('[data-city-jump="policy"]').tap();
  await expect(page.locator('#city-policy')).toBeFocused();
  await page.locator('[data-tax="high"]').tap();
  await expect(page.locator('[data-tax="high"]')).toHaveAttribute('aria-pressed', 'true');
  await page.locator('[data-city-jump="construction"]').tap();
  await expect(page.locator('#city-construction')).toBeFocused();
  const target = page.locator('[data-build="residential"]');
  const rect = await target.boundingBox();
  expect(rect!.height).toBeGreaterThanOrEqual(44);
  await target.tap();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

});
