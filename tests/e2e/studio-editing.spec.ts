import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

async function openLibrary(page: Page) {
  await page.goto('/mod/studio');
  await page.getByTestId('template-storm').click();
  if (!(await page.locator('#studio-library').isVisible())) await page.getByTestId('toggle-library').click();
  await page.getByTestId('tab-market').click();
}
async function customize(page: Page, name = 'SOL price') {
  await page.getByRole('textbox', { name: 'Search Market Objects' }).fill(name);
  await page.getByTestId('market-library').locator('.libitem').filter({ has: page.locator('b', { hasText: name }) }).first().getByRole('button', { name: 'Customize', exact: true }).click();
  await expect(page.getByTestId('object-editor')).toBeVisible();
}
async function exported(page: Page) {
  await page.getByTestId('project-menu').click();
  const download = page.waitForEvent('download');
  await page.getByTestId('export').click();
  return JSON.parse(readFileSync((await (await download).path())!, 'utf8')).spec;
}

test('visual object edits validate, persist, and change the calculation without JSON', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openLibrary(page);
  await customize(page);
  const editor = page.getByTestId('object-editor');
  await editor.getByTestId('object-name').fill('Demo price');
  await editor.getByLabel('CoinGecko coin ID', { exact: true }).fill('bitcoin');
  await editor.getByLabel('Input minimum', { exact: true }).fill('100');
  await editor.getByLabel('Input maximum', { exact: true }).fill('2');
  await editor.getByTestId('apply-object').click();
  await expect(page.getByTestId('object-error')).toContainText('max must exceed min');
  await editor.getByLabel('Input minimum', { exact: true }).fill('0');
  await editor.getByLabel('Input maximum', { exact: true }).fill('100000');
  await editor.getByTestId('apply-object').click();
  await expect(page.getByTestId('toast')).toContainText('Market object applied');
  const spec = await exported(page);
  expect(spec.objects[0].name).toBe('Demo price');
  expect(spec.objects[0].transform.source.assetId).toBe('bitcoin');
  expect(spec.objects[0].asset.id).toBe('bitcoin');
  expect(spec.objects[0].input).toEqual({ min: 0, max: 100000, scale: 'linear' });
  await expect(page.getByTestId('autosave')).toContainText('Draft saved');
  await page.reload();
  await page.getByTestId('tab-market').click();
  await expect(page.getByTestId('market-library').locator('.libitem').filter({ hasText: 'Demo price' })).toBeVisible();
});

test('advanced JSON rejects broken JSON and ID changes without losing the saved definition', async ({ page }) => {
  await openLibrary(page);
  await customize(page);
  const editor = page.getByTestId('object-editor');
  await editor.getByRole('button', { name: 'Advanced JSON' }).click();
  const json = editor.getByLabel('Object JSON');
  const original = await json.inputValue();
  await json.fill('{ broken');
  await editor.getByTestId('apply-object').click();
  await expect(page.getByTestId('object-error')).toContainText('JSON syntax');
  await json.fill(JSON.stringify({ ...JSON.parse(original), id: 'my.changed-id' }));
  await editor.getByRole('button', { name: 'Back to form' }).click();
  await expect(page.getByTestId('object-error')).toContainText('ID unchanged');
  await json.fill(original);
  await editor.getByRole('button', { name: 'Back to form' }).click();
  await expect(editor.getByTestId('object-name')).toHaveValue('SOL price (custom)');
});

test('complex sources retain their calculations when edited through form fields', async ({ page }) => {
  await openLibrary(page);
  for (const name of ['SOL 30-day realized volatility', 'Market heat', 'Change in sampled trending liquidity', 'Tokenized gold vs BTC']) {
    await customize(page, name);
    const editor = page.getByTestId('object-editor');
    await editor.getByTestId('object-name').fill(`Edited ${name}`);
    await editor.getByTestId('apply-object').click();
    await expect(page.getByTestId('toast')).toContainText('Market object applied');
    await expect(page.getByTestId('object-error')).toHaveCount(0);
    await editor.getByRole('button', { name: 'Close', exact: true }).click();
  }
  const spec = await exported(page);
  expect(spec.objects).toHaveLength(4);
  expect(spec.objects.map((o: { transform: { op: string } }) => o.transform.op)).toEqual(['realizedVolatility', 'weighted', 'pctChange', 'relative']);
});

for (const width of [1440, 393]) {
  test(`object deletion protects references, supports Cancel and Escape, and restores through Undo at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await openLibrary(page);
    await customize(page);
    await page.getByTestId('object-editor').getByRole('button', { name: 'Close', exact: true }).click();
    const card = page.getByTestId('market-library').locator('.libitem').filter({ hasText: '(custom)' });
    await card.getByRole('button', { name: 'Add node', exact: true }).click();
    await card.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByRole('alertdialog')).toContainText('Market Object node');
    await expect(page.getByTestId('confirm-delete')).toBeDisabled();
    await expect(page.getByTestId('confirm-cancel')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(card).toBeVisible();
    await page.getByTestId('undo').click(); // remove the new market node
    await card.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByRole('alertdialog')).toContainText('No rules use this object');
    await page.getByTestId('confirm-cancel').click();
    await expect(card).toBeVisible();
    await card.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByTestId('confirm-delete').click();
    await expect(card).toHaveCount(0);
    await page.getByTestId('undo').click();
    await expect(card).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  });
}

test('validation navigation reveals the hidden graph, centers the issue, and focuses its settings', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/mod/studio');
  await page.getByTestId('new-city').click();
  await page.getByTestId('add-not').click();
  await page.getByTestId('toggle-inspector').click();
  await page.getByTestId('focus-test-area').click();
  await page.getByTestId('validation').click();
  await expect(page.getByTestId('bottom-debugger')).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('issue').first().getByRole('button').click();
  await expect(page.getByTestId('node-inspector')).toBeVisible();
  await expect(page.getByTestId('connect-a')).toBeVisible();
  const node = page.locator('.react-flow__node[data-id="not1"]');
  await expect(node).toBeFocused();
  await expect(node).toBeInViewport();
  await expect(page.getByTestId('canvas-zoom')).toHaveText('100%');
});

test('Project menu supports keyboard, Escape, outside dismissal, dialogs, and export', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 900 });
  await openLibrary(page);
  const menu = page.getByTestId('project-menu');
  await menu.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('open-history')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await expect(page.getByTestId('open-history')).toBeHidden();
  await menu.click();
  await page.getByTestId('ws-title').click();
  await expect(page.getByTestId('open-history')).toBeHidden();
  await menu.click();
  await page.getByTestId('open-history').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  expect((await exported(page)).title).toBe('Storm Front');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});

test('Undo while a new object editor is open keeps Studio usable', async ({ page }) => {
  await openLibrary(page);
  await customize(page);
  await page.getByTestId('undo').click();
  await expect(page.getByTestId('studio-crash')).toHaveCount(0);
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByText('Object removed.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.getByTestId('redo').click();
  await expect(page.getByTestId('market-library').locator('.libitem').filter({ hasText: '(custom)' })).toHaveCount(1);
});
