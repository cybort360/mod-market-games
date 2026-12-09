// Captures submission screenshots from a RUNNING MOD server (real pages, real state).
//   node scripts/screenshots.ts http://localhost:3300 liquidity-drift-5e2875 liquidity-drift-remix-7c7acf
// Args: base URL, slug of a published game, slug of its remix. Output: docs/screenshots/*.png
import { mkdirSync } from 'node:fs';
import { chromium, devices } from '@playwright/test';

const [base = 'http://localhost:3300', gameSlug, remixSlug] = process.argv.slice(2);
const dir = 'docs/screenshots';
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch();
const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await desk.newPage();
const shot = async (name: string) => { await page.waitForTimeout(400); await page.screenshot({ path: `${dir}/${name}.png` }); console.log(`${dir}/${name}.png`); };
const closeTutorial = async () => { await page.locator('.shell').first().waitFor(); const b = page.locator('#g-tutorial-close'); if (await b.isVisible().catch(() => false)) await b.click(); };

// 1. Landing: the pitch and the live market → rule → world demo (sandbox storm scenario).
await page.goto(`${base}/mod`);
await page.locator('[data-scn="storm"]').click();
await page.locator('#signal[data-ready="storm"]').waitFor();
await shot('01-landing');

// 2. Flagship gameplay: Volatility mid-run under the storm scenario.
await page.goto(`${base}/mod/play/1`);
await closeTutorial();
await page.locator('#arc-start').click();
await page.keyboard.down('ArrowDown'); await page.waitForTimeout(900); await page.keyboard.up('ArrowDown');
await page.waitForTimeout(1200);
await page.locator('.shell').scrollIntoViewIfNeeded();
await shot('02-volatility-gameplay');

// 3. Market City and Narrative Wars identities.
await page.goto(`${base}/mod/play/0`); await closeTutorial(); await page.locator('[data-build="commercial"]').click(); await page.locator('#city-end').click();
await page.locator('.shell').scrollIntoViewIfNeeded(); await shot('03-market-city');
await page.goto(`${base}/mod/play/2`); await closeTutorial(); await page.locator('.shell').scrollIntoViewIfNeeded(); await shot('04-narrative-wars');

// 4. Studio: a rules graph template with market inputs wired to game effects.
await page.goto(`${base}/mod/studio`);
await page.getByTestId('template-storm').click();
await page.getByTestId('workspace').waitFor();
await page.waitForTimeout(800);
await shot('05-studio-rules-graph');

// 5. Published game page and its remix with attribution.
if (gameSlug) { await page.goto(`${base}/mod/g/${gameSlug}`); await page.getByTestId('game-title').waitFor(); await shot('06-published-game'); }
if (remixSlug) {
  await page.goto(`${base}/mod/g/${remixSlug}`); await page.getByTestId('remix-credit').waitFor(); await shot('07-remix-attribution');
  await page.getByTestId('chain-links').scrollIntoViewIfNeeded(); await shot('08-solana-verified-links');
}

// 6. Market Objects explorer.
await page.goto(`${base}/mod/market`); await page.waitForTimeout(800); await shot('09-market-objects');

// 7. Mobile.
const mob = await browser.newContext({ ...devices['Pixel 7'] });
const mp = await mob.newPage();
await mp.goto(`${base}/mod`); await mp.waitForTimeout(800); await mp.screenshot({ path: `${dir}/10-mobile-landing.png` }); console.log(`${dir}/10-mobile-landing.png`);
await browser.close();
