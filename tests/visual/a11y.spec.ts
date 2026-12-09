import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Automated WCAG 2.2 AA checks (axe-core) on every main surface. Serious and critical findings fail
// the run; anything lower is printed so it can be reviewed.
const PAGES: [string, string][] = [['comparison', '/mod/demo'], ['guided-studio', '/mod/studio?guided=liquidity'], ['landing', '/mod'], ['market-city', '/mod/play/0'], ['volatility', '/mod/play/1'], ['narrative-wars', '/mod/play/2'], ['studio', '/mod/studio'], ['market', '/mod/market'], ['shop', '/mod/shop'], ['account', '/mod/account'], ['signup', '/mod/signup'], ['styleguide', '/mod/styleguide']];

async function settle(page: Page) {
  await expect(page.locator('#main .loading:not([data-sample])')).toHaveCount(0);
  await page.waitForLoadState('networkidle');
}

for (const [name, path] of PAGES) {
  test(`a11y: ${name}`, async ({ page }) => {
    await page.goto(path);
    await settle(page);
    const close = page.locator('#g-tutorial-close');
    if (await close.isVisible().catch(() => false)) await close.click();
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    const fmt = (v: (typeof r.violations)[number]) => `${v.impact} ${v.id}: ${v.help} (${v.nodes.length}) → ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`;
    const minor = r.violations.filter((v) => v.impact !== 'serious' && v.impact !== 'critical');
    if (minor.length) console.log(`[${name}] review:\n  ${minor.map(fmt).join('\n  ')}`);
    expect(r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map(fmt)).toEqual([]);
  });
}
