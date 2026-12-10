import { test, expect } from '@playwright/test';

test('search, panel controls, and project settings preserve the graph', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/mod/studio');
  await page.getByTestId('template-storm').click();
  const nodes = page.locator('.react-flow__node');
  await expect(nodes.first()).toBeVisible();
  const original = await nodes.count();
  await page.getByTestId('node-search').fill('no-such-building-block');
  await expect(page.getByRole('status').filter({ hasText: 'No matching' })).toBeVisible();
  await page.getByRole('button', { name: 'Clear search', exact: true }).click();
  await page.getByTestId('node-search').fill('threshold');
  await expect(page.getByTestId('add-threshold')).toBeVisible();
  await expect(page.getByTestId('add-market-price')).toHaveCount(0);
  await page.getByTestId('toggle-inspector').click();
  await page.getByTestId('add-threshold').click();
  await expect(page.locator('#studio-inspector')).toBeVisible();
  await expect(nodes).toHaveCount(original + 1);
  await page.getByTestId('project-settings-button').click();
  await expect(page.getByTestId('title')).toBeVisible();
  await page.getByTestId('toggle-library').click();
  await page.getByTestId('toggle-inspector').click();
  await expect(page.locator('#studio-library')).toBeHidden();
  await expect(page.locator('#studio-inspector')).toBeHidden();
  await expect(nodes).toHaveCount(original + 1);
  await page.getByTestId('toggle-library').click();
  await expect(page.getByTestId('node-search')).toHaveValue('threshold');
});

test('focused testing preserves the preview and marks changed inputs until retested', async ({ page }) => {
  await page.goto('/mod/studio');
  await page.getByTestId('template-storm').click();
  await page.getByTestId('test-game-seed').fill('19');
  await page.getByTestId('dock-run-test').click();
  await expect(page.getByTestId('preview-seed')).toHaveText('19');
  await expect(page.getByTestId('preview-stale')).toHaveCount(0);
  await page.getByTestId('focus-test-area').click();
  await expect(page.locator('.ws-main')).toBeHidden();
  await expect(page.getByTestId('preview-seed')).toHaveText('19');
  await page.getByTestId('test-scenario').selectOption('quiet');
  await expect(page.getByTestId('preview-stale')).toBeVisible();
  await page.getByTestId('dock-run-test').click();
  await expect(page.getByTestId('preview-stale')).toHaveCount(0);
  await page.getByTestId('focus-test-area').click();
  await expect(page.locator('.ws-main')).toBeVisible();
  await expect(page.getByTestId('preview-seed')).toHaveText('19');
});

for (const width of [1024, 393]) {
  test(`Studio panels and testing fit a ${width}px screen`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/mod/studio');
    await page.getByTestId('template-storm').click();
    await expect(page.locator('#studio-library')).toBeHidden();
    await page.getByTestId('toggle-library').click();
    await page.getByTestId('node-search').fill('threshold');
    await expect(page.getByTestId('add-threshold')).toBeVisible();
    await page.getByTestId('toggle-library').click();
    await page.getByTestId('dock-run-test').click();
    await expect(page.getByTestId('preview-inputs')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}

for (const width of [1440, 393]) {
  test(`Market library keeps full methodology and actions usable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/mod/studio');
    await page.getByTestId('template-storm').click();
    if (width < 1100) await page.getByTestId('toggle-library').click();
    await page.getByTestId('tab-market').click();
    const library = page.getByTestId('market-library');
    await library.getByRole('textbox', { name: 'Search Market Objects' }).fill('SOL price');
    const card = library.locator('.libitem').first();
    await expect(card.locator('p')).toBeHidden();
    await card.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(card.locator('p')).toBeVisible();
    await expect(card.getByRole('link', { name: 'Inspect market data' })).toHaveAttribute('href', /\/mod\/market#mo\./);
    expect(await library.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const nodes = page.locator('.react-flow__node');
    const count = await nodes.count();
    await card.getByRole('button', { name: 'Add node', exact: true }).click();
    await expect(nodes).toHaveCount(count + 1);
    await card.getByRole('button', { name: 'Customize', exact: true }).click();
    await expect(page.getByTestId('object-editor')).toBeVisible();
    await expect(library.locator('.libitem').filter({ hasText: '(custom)' })).toHaveCount(1);
  });
}
