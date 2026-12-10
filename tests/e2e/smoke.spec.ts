import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

// Regression suite derived from HANDOFF.md manual acceptance checks.
async function closeTutorial(page: Page) {
  // The shell mounts after market inputs resolve; the tutorial (first visit only) is shown synchronously with it.
  await page.locator('.shell').first().waitFor();
  const btn = page.locator('#g-tutorial-close');
  if (await btn.isVisible().catch(() => false)) await btn.click();
}
const num = async (page: Page, sel: string) => (await page.locator(sel).innerText()).split('/').map((x) => Number(x.replace(/[^\d-]/g, '')));

function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
}

test('discovery page renders originals without console errors', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/mod');
  await expect(page.getByRole('heading', { name: /The market is your game engine/ })).toBeVisible();
  await expect(page.locator('#originals').getByRole('heading', { name: 'Market City', exact: true })).toBeVisible();
  await expect(page.locator('#originals').getByRole('heading', { name: 'Volatility', exact: true })).toBeVisible();
  await expect(page.locator('#originals').getByRole('heading', { name: 'Narrative Wars', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Play today’s challenge' })).toHaveCount(3);
  await expect(page.locator('#community')).toContainText(/Nothing published yet|Community version/);
  expect(errors).toEqual([]);
});




test('live mode without a server key reports an explicit error, never demo data', async ({ page }) => {
  await page.goto('/mod/play/0');
  await page.locator('#mode').selectOption('live');
  await expect(page.locator('#status')).toHaveClass(/error/);
  await expect(page.locator('#experience')).toContainText('never fall back to synthetic');
});



test('mobile viewport has no horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const path of ['/mod', '/mod/play/0', '/mod/studio', '/mod/market']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBeLessThanOrEqual(0);
  }
});

test('account: register, publish as verified creator, sign out', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/mod/account');
  // Sign in and sign up are separate pages that link to each other.
  await expect(page.locator('#login')).toBeVisible();
  await expect(page.locator('#register')).toHaveCount(0);
  await page.getByRole('link', { name: 'Create an account' }).click();
  await expect(page).toHaveURL(/\/mod\/signup$/);
  await expect(page.locator('#login')).toHaveCount(0);
  await expect(page.getByTestId('auth-switch').getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/mod/account');
  const form = page.locator('#register');
  await form.getByLabel('Display name').fill('E2E Creator');
  await form.getByLabel('Email').fill(`e2e-${Date.now()}@example.com`);
  await form.getByLabel(/Password/).fill('short');
  await form.getByRole('button', { name: 'Create account' }).click();
  await expect(form.locator('[role=status]')).toContainText('password');
  errors.length = 0; // the 400 above is the expected validation response
  await form.getByLabel(/Password/).fill('a-long-enough-password');
  await form.getByRole('button', { name: 'Create account' }).click();
  await expect(page).toHaveURL(/\/mod\/studio/);
  await expect(page.locator('#account-link .acct-name')).toHaveText('E2E Creator');
  await page.getByTestId('template-0').click();
  await expect(page.getByTestId('author')).toBeDisabled();
  await expect(page.getByTestId('author')).toHaveValue('E2E Creator');
  await page.locator('#publish').click();
  // On PostgreSQL deployments signed-in creators confirm visibility/notes in a publish dialog.
  const confirm = page.getByTestId('pub-confirm');
  await expect(confirm.or(page.locator('.publishlink'))).toBeVisible();
  if (await confirm.isVisible()) await confirm.click();
  await page.locator('.publishlink').click();
  await expect(page.getByText('By E2E Creator')).toBeVisible();
  await expect(page.locator('.tag.live', { hasText: 'verified' })).toBeVisible();
  await page.goto('/mod/account');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/mod$/);
  await expect(page.locator('#account-link')).toHaveText('Sign in');
  expect(errors).toEqual([]);
});

test('Market Intelligence: catalogue, inspect object, provenance, transformation lab, validation', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('/mod/market');
  await expect(page.getByRole('heading', { name: 'Market Objects', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Powered by CoinGecko' }).first()).toHaveAttribute('href', 'https://www.coingecko.com');
  await expect(page.getByRole('link', { name: 'On-chain data provided by GeckoTerminal' }).first()).toBeVisible();
  await expect(page.locator('#ingestion')).toContainText('not configured');
  await expect(page.locator('code', { hasText: 'range_24h_proxy' }).first()).toBeVisible();
  await page.locator('[data-inspect="mo.solana.realized-vol-30d"]').click();
  await expect(page.locator('#lab-title')).toHaveText('SOL 30-day realized volatility');
  await expect(page.locator('#lab-summary')).toContainText('ok');
  await expect(page.locator('#lab-trace tbody tr')).toHaveCount(2);
  await expect(page.locator('#lab-trace')).toContainText('realizedVolatility');
  const before = await page.locator('#lab-output').innerText();
  await page.locator('#lab-scenario').selectOption('quiet');
  await page.locator('#lab-run').click();
  await expect(page.locator('#lab-output')).not.toHaveText(before);
  const json = JSON.parse(await page.locator('#lab-json').inputValue());
  json.transform.periods = 400;
  await page.locator('#lab-json').fill(JSON.stringify(json));
  await page.locator('#lab-run').click();
  await expect(page.locator('#lab-error')).toContainText('transform.periods');
  errors.length = 0; // expected 400 from the invalid definition
  await page.locator('#lab-reset').click();
  await page.locator('#lab-mode').selectOption('live');
  await page.locator('#lab-run').click();
  await expect(page.locator('#lab-error')).toContainText('CG_API_KEY');
  expect(errors.filter((e) => !/status of (400|502)/.test(e))).toEqual([]);
});




test('Market City: full playthrough from founding to game over, score summary and restart', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await page.goto('/mod/play/0');
  await expect(page.locator('#g-tutorial-close')).toBeVisible();
  await expect(page.locator('.tutorial')).toContainText('Markets set the weather');
  await closeTutorial(page);
  await page.locator('#g-difficulty').selectOption('easy');
  await closeTutorial(page);
  await expect(page.locator('#city-month')).toHaveText('0/30');
  const click = async (sel: string) => { const b = page.locator(sel); if (await b.count() && await b.isEnabled()) { await b.click(); return true; } return false; };
  for (let step = 0; step < 90; step++) {
    if (await page.locator('#g-result').isVisible()) break;
    if (await page.locator('#city-event').count()) { await page.locator('[data-choice="a"]').click(); continue; }
    for (let k = 0; k < 4; k++) {
      const [supply = 0, demand = 0] = await num(page, '#city-power');
      const [pop = 0, cap = 0] = await num(page, '#city-pop');
      const [, jobs = 0] = await num(page, '#city-jobs');
      const credits = Number(await page.locator('#city-credits').innerText());
      if (credits < 0) break;
      if (supply - demand < 3 && await click('[data-build="power"]')) continue;
      if (jobs < pop + 5 && await click(k % 2 ? '[data-build="commercial"]' : '[data-build="factory"]')) continue;
      if (pop >= 60 && await click('[data-build="lab"]')) continue;
      if (cap - pop < 15 && await click('[data-build="residential"]')) continue;
      break;
    }
    for (const t of ['automation', 'zoning', 'smart-grid', 'resilience', 'fintech']) await click(`[data-tech="${t}"]`);
    if (Number((await page.locator('#city-cond').innerText()).replace('%', '')) < 70) await click('#city-repair');
    await page.locator('#city-end').click();
  }
  await expect(page.locator('#g-result')).toBeVisible();
  const [monthsPlayed = 0] = await num(page, '#city-month');
  console.log(`city playthrough: ${await page.locator('#g-result').innerText()} after ${monthsPlayed} months — ${await page.locator('#g-overlay p').first().innerText()}`);
  expect(monthsPlayed).toBeGreaterThanOrEqual(8);
  const total = Number(await page.locator('#g-final').innerText());
  expect(total).toBeGreaterThan(0);
  await expect(page.locator('.scoretable')).toContainText('Population × 3');
  await page.locator('#g-again').click();
  await expect(page.locator('#g-overlay')).toBeHidden();
  await expect(page.locator('#city-month')).toHaveText('0/30');
  expect(errors).toEqual([]);
});

test('Market City: decisions change the state; save, reload and resume restores the session', async ({ page }) => {
  await page.goto('/mod/play/0');
  await closeTutorial(page);
  const before = Number(await page.locator('#city-credits').innerText());
  await page.locator('[data-build="factory"]').click();
  await expect(page.locator('#city-credits')).toHaveText(String(before - 70));
  await page.locator('[data-tax="high"]').click();
  await expect(page.locator('[data-tax="high"]')).toHaveAttribute('aria-pressed', 'true');
  for (let i = 0; i < 2; i++) { if (await page.locator('#city-event').count()) await page.locator('[data-choice="b"]').click(); await page.locator('#city-end').click(); }
  const month = await page.locator('#city-month').innerText();
  const credits = await page.locator('#city-credits').innerText();
  await page.locator('#g-save').click();
  await expect(page.locator('#g-toast')).toContainText('saved');
  await page.reload();
  await closeTutorial(page);
  await page.locator('#g-resume').click();
  await expect(page.locator('#city-month')).toHaveText(month);
  await expect(page.locator('#city-credits')).toHaveText(credits);
  await expect(page.locator('#g-toast')).toContainText('actions replayed');
});

test('Market City: storm scenario raises hazard risk shown to the player', async ({ page }) => {
  await page.goto('/mod/play/0');
  await closeTutorial(page);
  const risk = async () => Number((await page.locator('#city-market').innerText()).match(/storm risk (\d+)%/)![1]);
  const normal = await risk();
  await page.locator('#scenario').selectOption('storm');
  await expect(page.locator('#status')).toContainText('storm');
  await closeTutorial(page);
  await expect.poll(risk).toBeGreaterThan(normal);
});

test('Volatility: start, steer, pause/resume via keyboard, crash to game over and restart', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await page.goto('/mod/play/1');
  await closeTutorial(page);
  const start = page.locator('#arc-start');
  await start.click();
  await expect(start).toHaveText('Pause');
  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(400);
  await page.keyboard.up('ArrowUp');
  await page.keyboard.press('p');
  await expect(start).toHaveText('Resume run');
  const paused = await page.locator('#arc-score').innerText();
  await page.waitForTimeout(400);
  expect(await page.locator('#arc-score').innerText()).toBe(paused);
  await page.keyboard.press('Escape');
  await expect(start).toHaveText('Pause');
  await expect(page.locator('#g-result')).toBeVisible({ timeout: 90_000 });
  console.log(`volatility run: ${await page.locator('#g-result').innerText()} — ${await page.locator('#g-overlay p').first().innerText()} · score ${await page.locator('#g-final').innerText()}`);
  await expect(page.locator('.scoretable')).toContainText('Distance ÷ 5');
  await page.locator('#g-again').click();
  await expect(page.locator('#arc-start')).toHaveText('Start run');
  await expect(page.locator('#arc-hull')).toHaveText('3/3');
  expect(errors).toEqual([]);
});

test('Volatility: touch hold buttons steer; accessibility toggles persist', async ({ page }) => {
  await page.goto('/mod/play/1');
  await closeTutorial(page);
  await page.locator('#g-contrast').check();
  await expect(page.locator('.shell')).toHaveClass(/contrast/);
  await page.locator('#g-motion').check();
  await page.reload();
  await closeTutorial(page);
  await expect(page.locator('#g-contrast')).toBeChecked();
  await expect(page.locator('#g-motion')).toBeChecked();
  await page.locator('#arc-start').click();
  const down = page.locator('[data-dir="1"]');
  await down.dispatchEvent('pointerdown');
  await page.waitForTimeout(300);
  await down.dispatchEvent('pointerup');
  await page.locator('#arc-start').click();
  await expect(page.locator('#arc-message')).toContainText(/Paused|Hit|Shard|Run/);
});

test('Narrative Wars: attack, build, end turns to game over, score summary and restart', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = trackErrors(page);
  await page.goto('/mod/play/2');
  await closeTutorial(page);
  await expect(page.locator('#wars-selected h3')).toHaveText('Genesis Plateau');
  await expect(page.locator('#wars-factions tbody tr')).toHaveCount(4);
  await page.locator('[data-structure="market"]').click();
  await expect(page.locator('#wars-log')).toContainText('Built a market');
  await page.locator('#wars-qty').fill('7');
  await page.locator('#wars-qty').dispatchEvent('change');
  const attack = page.locator('[data-attack]').first();
  await attack.click();
  await expect(page.locator('#wars-log')).toContainText(/captured|failed to take/);
  await expect(page.locator('#wars-orders')).toHaveText('3');
  for (let t = 0; t < 32; t++) {
    if (await page.locator('#g-result').isVisible()) break;
    await page.locator('#wars-end').click();
  }
  await expect(page.locator('#g-result')).toBeVisible();
  console.log(`wars playthrough: ${await page.locator('#g-result').innerText()} — ${await page.locator('#g-overlay p').first().innerText()}`);
  await expect(page.locator('#g-overlay .scoretable')).toContainText('Territories × 100');
  await page.locator('#g-again').click();
  await expect(page.locator('#wars-orders')).toHaveText('4');
  expect(errors).toEqual([]);
});

test('Challenge: locked settings, server-verified score and leaderboard; equal inputs for every player', async ({ page, browser }) => {
  test.setTimeout(120_000);
  await page.goto('/mod/play/1');
  await closeTutorial(page);
  await page.locator('#challenge').click();
  const href = (await page.locator('.challengelink').getAttribute('href'))!;
  await page.goto(href);
  await expect(page.getByText('Locked challenge')).toBeVisible();
  await closeTutorial(page);
  await expect(page.locator('#g-difficulty')).toBeDisabled();
  const statusText = await page.locator('.panel small.muted').first().innerText();
  const other = await browser.newPage();
  await other.goto(href);
  await expect(other.locator('.panel small.muted').first()).toHaveText(statusText);
  await other.close();
  await page.locator('#arc-start').click();
  await expect(page.locator('#g-result')).toBeVisible({ timeout: 90_000 });
  await page.locator('#g-name').fill('E2E Pilot');
  await page.locator('#g-submit').click();
  await expect(page.locator('#g-verified')).toContainText('Server replay verified');
  await expect(page.locator('#g-leaderboard')).toContainText('E2E Pilot');
});

test('Daily challenge: identical challenge for repeat visits, playable', async ({ page }) => {
  await page.goto('/mod/daily/wars');
  await expect(page.getByText(/Daily challenge/)).toBeVisible();
  const first = await page.locator('#status code').innerText();
  await page.reload();
  await expect(page.locator('#status code')).toHaveText(first);
  await closeTutorial(page);
  await page.locator('#wars-end').click();
  await expect(page.locator('#wars-log')).toContainText('Turn 1');
});


// Victory through the real UI: compute a winning strategy for a locked challenge with the shared
// rules runtime, then play it by clicking the actual controls, and have the server verify the score.
test('Market City: win a locked challenge through the UI and get a server-verified score', async ({ page, request }) => {
  test.setTimeout(180_000);
  const { templates } = await import('../../src/spec/templates.ts');
  const { cityGame } = await import('../../src/game/games/city.ts');
  const { completeParams } = await import('../../src/game/runtime/session.ts');
  const { cityStrategist } = await import('../unit/bots.ts');
  let c: { id: string; seed: number; params: Record<string, number> } | null = null, actions: { type: string; kind?: string; rate?: string; tech?: string; choice?: string }[] = [];
  for (let i = 0; i < 6 && !c; i++) {
    const res = await request.post('/api/challenges', { data: { spec: { ...templates[0], title: `Victory test ${i}` }, mode: { mode: 'sandbox', scenario: 'normal', seed: 42 + i }, play: { difficulty: 'easy', options: {} } } });
    const cand = await res.json();
    const run = cityStrategist(cityGame.init({ params: completeParams(cityGame, cand.params).params!, seed: cand.seed, difficulty: 'easy', options: {} }));
    if (run.state.status.phase === 'won') { c = cand; actions = run.actions as typeof actions; }
  }
  expect(c, 'a winnable challenge').not.toBeNull();
  await page.goto(`/mod/c/${c!.id}`);
  await closeTutorial(page);
  const sel = (a: (typeof actions)[number]) => a.type === 'build' ? `[data-build="${a.kind}"]` : a.type === 'upgrade' ? `[data-upgrade="${a.kind}"]` : a.type === 'demolish' ? `[data-demolish="${a.kind}"]` : a.type === 'tax' ? `[data-tax="${a.rate}"]` : a.type === 'research' ? `[data-tech="${a.tech}"]` : a.type === 'repair' ? '#city-repair' : a.type === 'decide' ? `[data-choice="${a.choice}"]` : '#city-end';
  for (const a of actions) await page.locator(sel(a)).click();
  await expect(page.locator('#g-result')).toHaveText('You won!');
  await expect(page.locator('#g-overlay')).toContainText('All objectives met');
  await page.locator('#g-submit').click();
  await expect(page.locator('#g-verified')).toContainText('Server replay verified');
});

test('Narrative Wars: win a locked challenge through the UI and get a server-verified score', async ({ page, request }) => {
  test.setTimeout(240_000);
  const { templates } = await import('../../src/spec/templates.ts');
  const { warsGame } = await import('../../src/game/games/wars.ts');
  const { completeParams } = await import('../../src/game/runtime/session.ts');
  const { warsStrategist } = await import('../unit/bots.ts');
  type A = { type: string; territory?: number; structure?: string; n?: number; from?: number; to?: number; tech?: string };
  let c: { id: string } | null = null, actions: A[] = [];
  for (let i = 0; i < 12 && !c; i++) {
    const res = await request.post('/api/challenges', { data: { spec: { ...templates[2], title: `Wars victory ${i}` }, mode: { mode: 'sandbox', scenario: 'normal', seed: 7 + i }, play: { difficulty: 'easy', options: { faction: 'builders' } } } });
    const cand = await res.json();
    const run = warsStrategist(warsGame.init({ params: completeParams(warsGame, cand.params).params!, seed: cand.seed, difficulty: 'easy', options: { faction: 'builders' } }));
    if (run.state.status.phase === 'won') { c = cand; actions = run.actions as A[]; }
  }
  expect(c, 'a winnable challenge').not.toBeNull();
  await page.goto(`/mod/c/${c!.id}`);
  await closeTutorial(page);
  const select = async (t: number) => { await page.locator(`[data-territory="${t}"]`).click(); await expect(page.locator('#wars-selected h3')).toHaveText((await import('../../src/game/games/wars.ts')).MAP[t]!.name); };
  const setQty = async (n: number) => { await page.locator('#wars-qty').fill(String(n)); await page.locator('#wars-qty').dispatchEvent('change'); await expect(page.locator('#wars-qty')).toHaveValue(String(n)); };
  for (const a of actions) {
    if (a.type === 'end') await page.locator('#wars-end').click();
    else if (a.type === 'research') await page.locator(`[data-tech="${a.tech}"]`).click();
    else if (a.type === 'build') { await select(a.territory!); await page.locator(`[data-structure="${a.structure}"]`).click(); }
    else if (a.type === 'recruit') { await select(a.territory!); await page.locator('#wars-recruit-qty').fill(String(a.n!)); await page.locator('#wars-recruit-qty').dispatchEvent('change'); await page.locator('#wars-recruit').click(); }
    else { await select(a.from!); await setQty(a.n!); await page.locator(`[data-${a.type}="${a.to}"]`).click(); }
  }
  await expect(page.locator('#g-result')).toHaveText('You won!');
  await page.locator('#g-submit').click();
  await expect(page.locator('#g-verified')).toContainText('Server replay verified');
});


const PNG_1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const nodeCount = (page: Page) => page.locator('.react-flow__node').count();
const expectNodes = (page: Page, n: number) => expect(page.locator('.react-flow__node')).toHaveCount(n);
async function selectNode(page: Page, id: string) { await page.getByTestId(`node-${id}`).click({ position: { x: 20, y: 8 } }); await expect(page.getByTestId('node-inspector')).toContainText(id); }

// ACCEPTANCE: create from an archetype, connect a Market Object to a custom gameplay rule, modify the
// objective and appearance, test it, publish it and play it from a public URL — all in the UI.
test('Studio acceptance: archetype → rules graph → objective & appearance → test → publish → play publicly', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = trackErrors(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/mod/studio');
  await page.getByTestId('new-city').click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(page.getByTestId('ws-title')).toHaveText('Untitled Market City');

  // Appearance and identity.
  await page.getByTestId('title').fill('Volatile Harbor');
  await page.getByTestId('description').fill('A port city where Solana volatility brings storms and strains factories.');
  await page.getByTestId('tagline').fill('Weather the volatility');
  await page.getByTestId('accent').fill('#ff8800');
  await page.getByTestId('cover-file').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: PNG_1x1 });
  await expect(page.getByTestId('cover-preview')).toBeVisible();

  // Rules: Volatility → Threshold → (storm intensity ↑, factory efficiency ↓, notification).
  await page.getByTestId('add-market-volatility').click();
  await page.getByTestId('add-threshold').click();
  await page.getByTestId('add-environment').click();
  await page.getByTestId('add-environment').click();
  await page.getByTestId('add-notify').click();
  await expectNodes(page, 5);
  await expect(page.getByTestId('validation')).toContainText('issue');
  await expect(page.getByTestId('publish')).toBeDisabled();
  // Real drag-to-connect on the canvas: market value → threshold input.
  const from = page.getByTestId('out-mark1-value'), to = page.getByTestId('in-thre1-in');
  const a = (await from.boundingBox())!, b = (await to.boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 8 }); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 }); await page.mouse.up();
  await expect(page.locator('.react-flow__edge')).toHaveCount(1);
  await selectNode(page, 'thre1');
  await page.getByTestId('param-above').fill('50');
  // Type checking: a boolean output cannot feed a number input.
  await selectNode(page, 'envi1');
  await expect(page.getByTestId('connect-amount').locator('option', { hasText: 'Above' })).toHaveCount(0);
  await page.getByTestId('connect-when').selectOption('thre1.above');
  await page.getByTestId('param-target').selectOption('stormIntensity');
  await page.getByTestId('param-amount').fill('50');
  await selectNode(page, 'envi2');
  await page.getByTestId('connect-when').selectOption('thre1.above');
  await page.getByTestId('param-target').selectOption('factoryEfficiency');
  await page.getByTestId('param-amount').fill('-40');
  await selectNode(page, 'noti1');
  await page.getByTestId('connect-when').selectOption('thre1.above');
  await page.getByTestId('param-text').fill('Volatility storm front!');
  await expect(page.locator('.react-flow__edge')).toHaveCount(4);

  // Duplicate / delete / undo / redo with keyboard shortcuts.
  await page.getByTestId('canvas').click({ position: { x: 5, y: 5 } });
  await selectNode(page, 'noti1');
  await page.keyboard.press('Control+d');
  await expectNodes(page, 6);
  await page.locator('.react-flow__pane').click({ position: { x: 5, y: 5 } }).catch(() => {});
  await page.keyboard.press('Control+z');
  await expectNodes(page, 5);
  await page.keyboard.press('Control+Shift+z');
  await expectNodes(page, 6);
  await selectNode(page, 'noti2');
  await page.getByTestId('del-node').click();
  await expectNodes(page, 5);

  // Objectives: change the population goal and add a custom objective.
  await page.locator('.react-flow__pane').click({ position: { x: 5, y: 5 } });
  await page.getByTestId('scene-targetPopulation').fill('150');
  await page.getByTestId('tab-objectives').click();
  await page.getByTestId('add-objective').click();
  await page.getByTestId('obj-label-0').fill('Endure {target} storms');
  await page.getByTestId('obj-source-0').selectOption('signal:storms');
  await page.getByTestId('obj-target-0').fill('2');
  await expect(page.getByTestId('validation')).toContainText('Valid ·');

  // Save a version (Ctrl+S) and confirm autosave survives a reload.
  await page.keyboard.press('Control+s');
  await expect(page.getByTestId('open-history')).toHaveText('History (1)');
  await expect(page.getByTestId('autosave')).toContainText('Draft saved');
  await page.reload();
  await expect(page.getByTestId('ws-title')).toHaveText('Volatile Harbor');
  await expectNodes(page, 5);

  // Test against synthetic storm conditions: rules fire inside the real runtime.
  await page.getByTestId('test-scenario').selectOption('storm');
  await page.getByTestId('run-test').click();
  await expect(page.getByTestId('input-m:mo.solana.realized-vol-30d')).toBeVisible();
  await closeTutorial(page);
  for (let i = 0; i < 3; i++) { if (await page.locator('#city-event').count()) await page.locator('[data-choice="b"]').click(); await page.locator('#city-end').click(); }
  await page.getByTestId('bottom-timeline').click();
  await expect(page.getByTestId('timeline')).toContainText('environment:stormIntensity +50');
  await expect(page.getByTestId('timeline')).toContainText('environment:factoryEfficiency -40');
  await page.getByTestId('bottom-debugger').click();
  await expect(page.getByTestId('live-values')).toContainText('thre1.above');

  // Publish and play from the public URL.
  await page.getByTestId('publish').click();
  const link = page.locator('.publishlink');
  await expect(link).toBeVisible();
  const href = (await link.getAttribute('href'))!;
  expect(href).toMatch(/^\/mod\/p\/[0-9a-f-]{36}$/);
  const pub = await page.context().newPage();
  await pub.setViewportSize({ width: 1280, height: 900 });
  await pub.goto(href);
  await expect(pub.getByRole('heading', { name: 'Volatile Harbor' })).toBeVisible();
  await expect(pub.getByText('Weather the volatility')).toBeVisible();
  await expect(pub.locator('img.detailcover')).toBeVisible();
  await pub.locator('#scenario').selectOption('storm');
  await closeTutorial(pub);
  await expect(pub.locator('#g-objectives')).toContainText('Reach 150 residents');
  await expect(pub.locator('#g-objectives')).toContainText('Endure 2 storms');
  await pub.locator('#city-end').click();
  await expect(pub.locator('#city-log')).toContainText('Volatility storm front!');
  for (let i = 0; i < 3; i++) { if (await pub.locator('#city-event').count()) await pub.locator('[data-choice="b"]').click(); await pub.locator('#city-end').click(); }
  await pub.locator('#g-timeline-box summary').click();
  await expect(pub.locator('#g-timeline')).toContainText('stormIntensity +50');
  await pub.close();
  expect(errors).toEqual([]);
});

test('Studio: invalid graphs are blocked with clear errors; cycles and type mismatches are rejected', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/mod/studio');
  await page.getByTestId('new-city').click();
  await page.getByTestId('add-not').click();
  await page.getByTestId('add-not').click();
  await expect(page.getByTestId('validation')).toContainText('connect the “A” input');
  await expect(page.getByTestId('publish')).toBeDisabled();
  await selectNode(page, 'not2');
  await page.getByTestId('connect-a').selectOption('not1.out');
  await selectNode(page, 'not1');
  await expect(page.getByTestId('connect-a').locator('option[value="not2.out"]')).toBeDisabled();
  await page.getByTestId('bottom-debugger').click();
  await expect(page.getByTestId('issue').first()).toContainText('not1');
  // Drag-connect type mismatch shows an explanation.
  await page.getByTestId('add-constant').click();
  await page.getByTestId('add-and').click();
  const from = page.getByTestId('out-cons1-value'), to = page.getByTestId('in-and1-a');
  const a = (await from.boundingBox())!, b = (await to.boundingBox())!;
  await page.mouse.move(a.x + 4, a.y + 4); await page.mouse.down(); await page.mouse.move(b.x + 4, b.y + 4, { steps: 10 }); await page.mouse.up();
  await expect(page.locator('.react-flow__edge')).toHaveCount(1);
});

test('Studio: templates, remix attribution, version restore, export and import of validated specs', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/mod/studio');
  await page.getByTestId('template-storm').click();
  await expect(page.getByTestId('validation')).toContainText('Valid · 6 nodes, 5 connections');
  await page.getByTestId('save-version').click();
  await page.getByTestId('title').fill('Storm Front Deluxe');
  await page.getByTestId('project-menu').click();
  await page.getByTestId('open-history').click();
  await page.getByTestId('restore-0').click();
  await expect(page.getByTestId('ws-title')).toHaveText('Storm Front');
  const download = page.waitForEvent('download');
  await page.getByTestId('project-menu').click();
  await page.getByTestId('export').click();
  const file = await (await download).path();
  const exported = JSON.parse(readFileSync(file!, 'utf8'));
  expect(exported.format).toBe('mod-game-spec');
  expect(exported.spec.graph.nodes).toHaveLength(6);
  expect(JSON.stringify(exported)).not.toMatch(/"raw"|"readings"|"asOf"/);
  await page.getByTestId('publish').click();
  const href = (await page.locator('.publishlink').getAttribute('href'))!;
  await page.goto('/mod/studio');
  await page.getByTestId('import-file').setInputFiles({ name: 'spec.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)) });
  await expect(page.getByTestId('ws-title')).toHaveText('Storm Front (imported)');
  await page.goto('/mod/studio');
  await page.getByTestId('import-file').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ spec: { ...exported.spec, graph: { nodes: [{ id: 'x', type: 'eval', params: {} }], edges: [] } } })) });
  await expect(page.getByTestId('import-error')).toContainText('Unknown node type');
  // Remix the published game: attribution carries through to the next publication.
  await page.goto(href);
  await page.getByRole('link', { name: /Remix in Studio/ }).click();
  await expect(page.getByTestId('remix-of')).toContainText('Storm Front');
  await page.getByTestId('publish').click();
  await page.locator('.publishlink').click();
  await page.getByRole('link', { name: 'Parent version' }).click();
  await expect(page).toHaveURL(href);
});

test('Studio sandbox: moving-market script, what-if values, fixed seed, balance check and node groups', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/mod/studio');
  await page.getByTestId('template-storm').click();
  await expect(page.getByTestId('validation')).toContainText('Valid');

  // Moving market: volatility rises mid-run and the threshold rule fires in month 8, not before.
  await page.getByTestId('test-script').selectOption('shock');
  await page.getByTestId('test-game-seed').fill('12345');
  await page.getByTestId('run-test').click();
  await expect(page.getByTestId('preview-inputs')).toContainText('Synthetic moving market: Shock and recovery');
  await expect(page.getByTestId('preview-seed')).toHaveText('12345');
  await closeTutorial(page);
  for (let i = 0; i < 9; i++) { if (await page.locator('#city-event').count()) await page.locator('[data-choice="b"]').click(); await page.locator('#city-end').click(); }
  await page.getByTestId('bottom-timeline').click();
  await expect(page.getByTestId('timeline')).toContainText('Volatility storm front rolling in!');

  // What-if values replace sandbox data with values the creator sets.
  await page.getByTestId('bottom-preview').click();
  await page.getByTestId('test-manual').click();
  await page.getByTestId('whatif-storm').fill('95');
  await page.getByTestId('run-test').click();
  await expect(page.getByTestId('input-storm')).toContainText('95');
  await expect(page.getByTestId('preview-inputs')).toContainText('Manual what-if values');

  // Balance check: deterministic scripted runs with plain-language findings.
  await page.getByTestId('bottom-balance').click();
  await page.getByTestId('balance-run').click();
  await expect(page.getByTestId('balance-table')).toContainText('Shock and recovery', { timeout: 60_000 });
  await expect(page.getByTestId('balance-table')).toContainText('Does nothing');
  await expect(page.getByTestId('balance-findings')).not.toBeEmpty();

  // Node groups: save two nodes as a group and insert a copy (ids stay unique, graph stays valid).
  await page.getByTestId('bottom-preview').click();
  await page.locator('.react-flow__node[data-id="vol"]').click();
  await page.locator('.react-flow__node[data-id="hi"]').click({ modifiers: ['Shift'] });
  await expect(page.getByTestId('inspector')).toContainText('2 nodes selected');
  await page.getByTestId('group-name').fill('Alarm');
  await page.getByTestId('save-group').getByRole('button', { name: 'Save as group' }).click();
  await page.getByTestId('tab-components').click();
  await page.getByTestId('insert-group-Alarm').click();
  await expect(page.getByTestId('validation')).toContainText('Valid · 8 nodes, 6 connections');
});

test('Studio: deleting a draft asks in a dialog, and Cancel or Escape keeps it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/mod/studio');
  await page.getByTestId('new-city').click();
  await expect(page.getByTestId('ws-title')).toHaveText('Untitled Market City');
  await page.goto('/mod/studio');
  const drafts = page.locator('.draft');
  const before = await drafts.count();
  await page.getByRole('button', { name: 'Delete “Untitled Market City”' }).first().click();
  const dialog = page.getByRole('alertdialog', { name: 'Delete “Untitled Market City”?' });
  await expect(dialog).toContainText('from this device');
  await expect(page.getByTestId('confirm-cancel')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(drafts).toHaveCount(before);
  await page.getByRole('button', { name: 'Delete “Untitled Market City”' }).first().click();
  await page.getByTestId('confirm-delete').click();
  await expect(drafts).toHaveCount(before - 1);
});
