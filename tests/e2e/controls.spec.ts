import { test, expect } from '@playwright/test';

test('dropdowns support pointer opening, Escape, and keyboard selection without losing their value', async ({ page }) => {
  await page.goto('/mod/demo');
  await expect(page.getByTestId('comparison-original')).toBeVisible();
  const scenario = page.getByLabel('Market scenario');
  await scenario.click();
  await page.keyboard.press('Escape');
  await expect(scenario).toHaveValue('storm');
  await scenario.click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(scenario).toHaveValue('normal');
  await expect(page.locator('#demo-status')).toContainText('synthetic normal');
  await expect(page.getByTestId('comparison-original')).toBeVisible();
  const source = page.getByLabel('Data source');
  await expect(source.locator('option[value="live"]')).toBeDisabled();
  await source.click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(source).toHaveValue('sandbox');
  await expect(page.locator('#demo-game .shell')).toBeVisible();
});
