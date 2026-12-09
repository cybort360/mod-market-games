import { test, expect, type Page } from '@playwright/test';

async function closeTutorial(page: Page) {
  const button = page.locator('#g-tutorial-close');
  if (await button.isVisible()) await button.click();
}

async function session(page: Page) {
  return page.locator('#demo-game').evaluate((el) => {
    const s = (el as HTMLElement & { __ctl: { session: { seed: number; difficulty: string; params: Record<string, number>; options: Record<string, string> } } }).__ctl.session;
    return { seed: s.seed, difficulty: s.difficulty, params: s.params, options: s.options };
  });
}

test('comparison plays both mappings with one snapshot and fixed settings', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/mod');
  await page.getByRole('link', { name: 'Change a rule. Play the difference.' }).click();
  await expect(page.locator('#demo-status')).toContainText('SANDBOX');
  await expect(page.getByTestId('comparison-original')).toBeVisible();
  await expect(page.locator('#demo-game .shell')).toBeVisible();
  await closeTutorial(page);
  const a = await session(page);
  await page.getByRole('button', { name: 'Play reversed rule', exact: true }).click();
  const b = await session(page);
  expect(a.seed).toBe(7);
  expect(b.seed).toBe(a.seed);
  expect(a.difficulty).toBe('normal');
  expect(b.options).toEqual(a.options);
  expect(b.params.density).not.toBe(a.params.density);
  for (const key of ['speed', 'events', 'intensity']) expect(b.params[key]).toBe(a.params[key]);
  await expect(page.locator('#g-difficulty')).toBeDisabled();
  await expect(page.locator('[data-option="course"]')).toBeDisabled();
  await page.locator('#g-new').click();
  expect(await session(page)).toEqual(b);
  await expect(page.locator('#demo-create')).toHaveAttribute('href', /rule=reversed/);
  expect(errors).toEqual([]);
});

test('guided creation preserves the rule through save, publish, public play, and remix', async ({ page }) => {
  await page.goto('/mod/studio?guided=liquidity');
  await expect(page.getByTestId('creation-guide')).toBeVisible();
  await page.getByTestId('title').fill(`Guided Drift ${Date.now()}`);
  await page.getByTestId('guide-reversed').click();
  await expect(page.getByTestId('guide-reversed')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Test guided game', exact: true }).click();
  await expect(page.getByTestId('preview-inputs')).toContainText('data seed 7');
  await expect(page.getByTestId('preview-seed')).toHaveText('7');
  const density = Number(await page.getByTestId('input-density').locator('b').innerText());
  await expect(page.getByTestId('autosave')).toContainText('saved');
  await page.reload();
  await expect(page.getByTestId('guide-reversed')).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Publish your version', exact: true }).click();
  await expect(page.getByTestId('published')).toBeVisible();
  const publicPath = await page.locator('.publishlink').getAttribute('href');
  const publication = await (await page.request.get(`/api/publications/${publicPath!.split('/').pop()}`)).json();
  const rule = publication.spec.rules.find((r: { target: string }) => r.target === 'density');
  expect(rule).toEqual({ target: 'density', object: 'mo.solana-trending.liquidity', low: 20, high: 90 });
  // Compare the public version to the same synthetic snapshot used in Studio.
  const resolved = await (await page.request.post('/api/market/resolve', { data: { spec: publication.spec, mode: { mode: 'sandbox', scenario: 'storm', seed: 7 } } })).json();
  expect(resolved.params.density).toBe(density);
  await page.locator('.publishlink').click();
  await expect(page.locator('#session-impact')).toContainText('How the market shapes this run');
  await page.getByRole('link', { name: /Remix in Studio/ }).click();
  await expect(page.getByTestId('remix-of')).toContainText(publication.spec.title);
  await page.getByTestId('publish').click();
  await expect(page.getByTestId('published')).toBeVisible();
  const remixPath = await page.locator('.publishlink').getAttribute('href');
  const remix = await (await page.request.get(`/api/publications/${remixPath!.split('/').pop()}`)).json();
  expect(remix.parent).toBe(publication.id);
  expect(remix.spec.rules).toEqual(publication.spec.rules);
});

test('failed live comparison clears the previous course and never presents sandbox as live', async ({ page }) => {
  await page.route('**/api/config', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...await response.json(), liveConfigured: true } });
  });
  await page.route('**/api/market/resolve', async (route) => {
    if (route.request().postDataJSON().mode.mode === 'live') await route.fulfill({ status: 503, json: { error: 'Provider unavailable', code: 'DATA_UNAVAILABLE' } });
    else await route.continue();
  });
  await page.goto('/mod/demo');
  await expect(page.getByTestId('comparison-original')).toBeVisible();
  await page.locator('#demo-source').selectOption('live');
  await expect(page.locator('#demo-status')).toContainText('Provider unavailable');
  await expect(page.locator('#demo-comparison')).toContainText('Failed live data never switches');
  await expect(page.locator('#demo-game .shell')).toHaveCount(0);
  await expect(page.locator('#demo-source-detail')).toBeEmpty();
  await page.locator('#demo-source').selectOption('sandbox');
  await expect(page.getByTestId('comparison-original')).toBeVisible();
});

test('comparison supports mobile play without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/mod/demo');
  await expect(page.getByTestId('comparison-reversed')).toBeVisible();
  await closeTutorial(page);
  await page.getByRole('button', { name: 'Play reversed rule', exact: true }).click();
  await page.locator('#arc-start').click();
  await expect(page.locator('#demo-game .shell')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
