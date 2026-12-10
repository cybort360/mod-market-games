import { test, expect, type Page } from '@playwright/test';

async function openWar(page: Page) {
  await page.goto('/mod/play/2');
  await page.locator('.shell').waitFor();
  const tutorial = page.locator('#g-tutorial-close');
  if (await tutorial.isVisible()) await tutorial.click();
}

test('War map inspection and keyboard navigation do not issue attacks', async ({ page }) => {
  await openWar(page);
  const credits = await page.locator('#wars-credits').innerText();
  await page.locator('[data-territory="1"]').click();
  await expect(page.locator('#wars-inspected')).toContainText('Hashwood');
  await expect(page.locator('#wars-selected h3')).toHaveText('Genesis Plateau');
  await expect(page.locator('#wars-orders')).toHaveText('4');
  await expect(page.locator('#wars-credits')).toHaveText(credits);
  await page.locator('[data-territory="0"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-territory="1"]')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.locator('[data-territory="1"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#wars-orders')).toHaveText('4');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('.wars-command')).toContainText('Turn 2');
});

test('War recruitment and sending use separate, stable inputs with visible costs and garrison limits', async ({ page }) => {
  await openWar(page);
  const recruit = page.locator('#wars-recruit-qty'), send = page.locator('#wars-qty');
  await recruit.fill('3');
  await expect(page.locator('#wars-recruit-note')).toContainText('24 credits + 12 materials');
  await expect(send).toHaveValue('5');
  await recruit.press('ArrowUp');
  await expect(recruit).toHaveValue('4');
  await expect(recruit).toBeFocused();
  await send.fill('99');
  await expect(send).toHaveAttribute('aria-invalid', 'true');
  await expect(send).toHaveValue('99');
  await expect(page.locator('[data-attack="1"]')).toBeDisabled();
  await expect(page.locator('#wars-send-note')).toContainText('Leave one troop behind');
  await page.locator('[data-war-action="send-max"]').click();
  await expect(send).toHaveValue('7');
  await expect(recruit).toHaveValue('4');
  await page.locator('#wars-recruit').click();
  await expect(page.locator('#wars-credits')).toHaveText('28');
  await expect(page.locator('#wars-materials')).toHaveText('14');
  await expect(page.locator('#wars-orders')).toHaveText('4');
  await expect(page.locator('[data-wars-group="recruit"]')).toBeFocused();
  await page.locator('[data-war-action="send-max"]').click();
  await expect(send).toHaveValue('11');
});

test('War blocked actions explain requirements and preserve keyboard focus', async ({ page }) => {
  await openWar(page);
  await expect(page.locator('#wars-structure-note-fort')).toContainText('Already built');
  await expect(page.locator('#wars-tech-note-logistics')).toContainText('Needs 15 research');
  await page.locator('[data-structure="market"]').click();
  await expect(page.locator('[data-structure="market"]')).toBeDisabled();
  await expect(page.locator('[data-wars-group="structure-market"]')).toBeFocused();
  await expect(page.locator('#wars-feedback')).toContainText('Built a market');
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('.wars-command')).toContainText('Turn 2');
  await expect(page.locator('[data-wars-group="structure-market"]')).toBeFocused();
});

test.describe('War touch controls', () => {
  test.use({ hasTouch: true });
  test('explicit attacks and section controls fit a narrow phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await openWar(page);
    await page.locator('#wars-inspect').selectOption('1');
    await expect(page.locator('#wars-inspected')).toContainText('Hashwood');
    await expect(page.locator('#wars-orders')).toHaveText('4');
    await page.locator('[data-war-action="jump-orders"]').tap();
    await expect(page.locator('#wars-selected')).toBeFocused();
    await page.locator('[data-war-action="send-max"]').tap();
    const attack = page.locator('[data-attack="1"]');
    expect((await attack.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await attack.tap();
    await expect(page.locator('#wars-orders')).toHaveText('3');
    await expect(page.locator('#wars-feedback')).toContainText(/captured|failed to take/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
});
