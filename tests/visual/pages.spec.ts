import { test, expect, type Page } from '@playwright/test';

// Visual regression: each main surface must keep its designed look. Anything that legitimately
// changes per run (resolution timestamps, ingestion counters) is masked, not ignored wholesale.
// Practice games start from a random seed; pin the random source so every run draws the same game.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    let x = 0x9e3779b9;
    crypto.getRandomValues = (<T extends ArrayBufferView | null>(arr: T): T => { const a = arr as unknown as Uint32Array; for (let i = 0; i < a.length; i++) { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; a[i] = x >>> 0; } return arr; }) as typeof crypto.getRandomValues;
  });
});

async function ready(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  const close = page.locator('#g-tutorial-close');
  if (await close.isVisible().catch(() => false)) await close.click();
  await page.waitForLoadState('networkidle');
  await page.mouse.move(0, 0); // no stray :hover from the last click (full-page captures resize the viewport under the pointer)
  // Sticky panels follow the scroll position, which a full-page capture changes mid-shot; pin them.
  await page.addStyleTag({ content: '.shell-main .objectives { position: static !important; }' });
  await page.evaluate(() => window.scrollTo(0, 0));
}

test('landing', async ({ page }) => {
  await page.goto('/mod');
  await expect(page.locator('#signal')).toHaveAttribute('data-ready', 'normal');
  await ready(page);
  await expect(page).toHaveScreenshot('landing.png', { fullPage: true });
});

for (const [name, i] of [['market-city', 0], ['volatility', 1], ['narrative-wars', 2]] as const) {
  test(`play: ${name}`, async ({ page }) => {
    await page.goto(`/mod/play/${i}`);
    await page.locator('.shell').first().waitFor();
    await expect(page.locator('#status')).not.toBeEmpty();
    await ready(page);
    // The live game surface animates on a clock (canvas glow, SVG weather), so it is masked; static game art is covered by the landing and card snapshots.
    await expect(page).toHaveScreenshot(`play-${name}.png`, { fullPage: true, mask: [page.locator('#status'), page.locator('.gameview, .warsmap, #game-area canvas')] });
  });
}

test('studio start', async ({ page }) => {
  await page.goto('/mod/studio');
  await page.getByTestId('studio-home').waitFor();
  await ready(page);
  await expect(page).toHaveScreenshot('studio.png', { fullPage: true });
});

test('market objects (top of page)', async ({ page }) => {
  await page.goto('/mod/market');
  await page.locator('#objects').waitFor();
  await ready(page);
  await expect(page).toHaveScreenshot('market.png', { mask: [page.locator('#ingestion')] });
});

for (const [name, path] of [['shop', '/mod/shop'], ['account', '/mod/account'], ['signup', '/mod/signup'], ['styleguide', '/mod/styleguide']] as const) {
  test(name, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator('#main .loading:not([data-sample])')).toHaveCount(0);
    await ready(page);
    await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true });
  });
}

test('studio workspace', async ({ page }) => {
  await page.goto('/mod/studio');
  await page.getByTestId('template-storm').click();
  await page.getByTestId('workspace').waitFor();
  await ready(page);
  await page.waitForTimeout(600); // React Flow fitView settles
  await expect(page).toHaveScreenshot('studio-workspace.png', { mask: [page.locator('.ws-status'), page.getByTestId('autosave')] });
});


test('market rule comparison', async ({ page }) => {
  await page.goto('/mod/demo');
  await page.getByTestId('comparison-original').waitFor();
  await ready(page);
  await expect(page).toHaveScreenshot('comparison.png', { fullPage: true, mask: [page.locator('#demo-status'), page.locator('#demo-game canvas')] });
});

test('studio market library', async ({ page }) => {
  await page.goto('/mod/studio');
  await page.getByTestId('template-storm').click();
  if (!(await page.locator('#studio-library').isVisible())) await page.getByTestId('toggle-library').click();
  await page.getByTestId('tab-market').click();
  await ready(page);
  await expect(page.locator('#studio-library')).toHaveScreenshot('studio-market-library.png');
});

for (const surface of ['project menu', 'object editor', 'object deletion'] as const) {
  test(`studio ${surface}`, async ({ page }) => {
    await page.goto('/mod/studio');
    await page.getByTestId('template-storm').click();
    if (surface === 'project menu') {
      await page.getByTestId('project-menu').click();
      await ready(page);
      await expect(page.locator('.project-menu-items')).toHaveScreenshot('studio-project-menu.png');
      return;
    }
    if (!(await page.locator('#studio-library').isVisible())) await page.getByTestId('toggle-library').click();
    await page.getByTestId('tab-market').click();
    await page.getByRole('textbox', { name: 'Search Market Objects' }).fill('SOL price');
    await page.getByTestId('market-library').locator('.libitem').filter({ has: page.locator('b', { hasText: /^SOL price$/ }) }).getByRole('button', { name: 'Customize', exact: true }).click();
    await ready(page);
    if (surface === 'object editor') {
      await expect(page.locator('#studio-inspector')).toHaveScreenshot('studio-object-editor.png');
    } else {
      await page.getByTestId('object-editor').getByRole('button', { name: 'Close', exact: true }).click();
      await page.getByTestId('market-library').locator('.libitem').filter({ hasText: '(custom)' }).getByRole('button', { name: 'Delete', exact: true }).click();
      await expect(page.getByRole('alertdialog')).toHaveScreenshot('studio-object-delete.png');
    }
  });
}
