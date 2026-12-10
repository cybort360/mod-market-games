import { test, expect, type Browser, type Page } from '@playwright/test';

// Distribution platform, in the browser, with independent accounts (separate browser contexts).
// Requires the PostgreSQL deployment: E2E_DATABASE_URL=postgres://... npx playwright test
test.skip(!process.env.E2E_DATABASE_URL, 'platform features require PostgreSQL (set E2E_DATABASE_URL)');

const stamp = Date.now().toString(36);
async function newUser(browser: Browser, name: string, email = `${name.toLowerCase()}-${stamp}@example.com`) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage();
  page.on('dialog', (d) => void d.accept());
  await page.goto('/mod/signup');
  const f = page.locator('#register');
  await f.getByLabel('Display name').fill(name);
  await f.getByLabel('Email').fill(email);
  await f.getByLabel(/Password/).fill('a-long-enough-password');
  await f.getByRole('button', { name: 'Create account' }).click();
  await expect(page.locator('#account-link .acct-name')).toHaveText(name);
  return { page, ctx, email };
}
async function closeTutorial(page: Page) {
  await page.locator('.shell').first().waitFor();
  const btn = page.locator('#g-tutorial-close');
  if (await btn.isVisible().catch(() => false)) await btn.click();
}
async function playCityToEnd(page: Page) {
  for (let i = 0; i < 80 && !(await page.locator('#g-result').isVisible()); i++) {
    if (await page.locator('#city-event').count()) await page.locator('[data-choice="b"]').click();
    else await page.locator('#city-end').click();
  }
  await expect(page.locator('#g-result')).toBeVisible();
}

test('creator loop across accounts: create → publish → discover → play → feedback → analytics → new version → moderation → shop → deletion', async ({ browser }) => {
  test.setTimeout(240_000);
  const title = `Loop City ${stamp}`;

  // ---- Creator builds and publishes in MOD Studio ----
  const creator = await newUser(browser, 'Creator');
  const cp = creator.page;
  await cp.goto('/mod/studio');
  await cp.getByTestId('template-storm').click();
  await cp.getByTestId('title').fill(title);
  await cp.getByTestId('tagline').fill('Feedback-driven storms');
  await expect(cp.getByTestId('validation')).toContainText('Valid ·');
  await cp.getByTestId('publish').click();
  await cp.getByTestId('pub-visibility').selectOption('public');
  await cp.getByTestId('pub-notes').fill('First public release');
  await cp.getByTestId('pub-confirm').click();
  const gameLink = cp.getByTestId('game-page');
  await expect(gameLink).toBeVisible();
  const gameUrl = (await gameLink.getAttribute('href'))!;
  expect(gameUrl).toMatch(/^\/mod\/g\/loop-city-[a-z0-9]+-[0-9a-f]{6}$/);
  await expect(cp.getByTestId('publish')).toHaveText('Release version');

  // ---- Player discovers it, plays as a member, leaves feedback ----
  const player = await newUser(browser, 'Player');
  const pp = player.page;
  await pp.goto('/mod');
  await expect(pp.locator('#recent')).toContainText(title);
  await pp.locator('#search input[name="q"]').fill(stamp);
  await pp.locator('#search').getByRole('button', { name: 'Search' }).click();
  await expect(pp.locator('[data-game]').first()).toContainText(title);
  await pp.locator(`[data-game] a`, { hasText: title }).first().click();
  await expect(pp.getByTestId('game-title')).toHaveText(title);
  await expect(pp.getByTestId('game-stats')).toContainText('Sessions0');
  await pp.getByTestId('play-button').click();
  await closeTutorial(pp);
  await playCityToEnd(pp);
  await pp.goto(gameUrl);
  await expect(pp.getByTestId('game-stats')).toContainText('Sessions1');
  await expect(pp.getByTestId('game-stats')).toContainText('Completed1');
  await pp.locator('[data-rate="4"]').click();
  await expect(pp.locator('#g-note')).toContainText('Rated 4 stars');
  await pp.goto(gameUrl);
  await pp.locator('#g-comment textarea').fill('Great storms <script>alert(1)</script>');
  await pp.locator('#g-comment button').click();
  await expect(pp.getByTestId('comments')).toContainText('Great storms <script>alert(1)</script>', { timeout: 10_000 });
  await pp.getByTestId('favourite').click();
  await expect(pp.getByTestId('favourite')).toHaveText('Favourited', { timeout: 10_000 });
  await expect(pp.getByTestId('favourite')).toHaveAttribute('aria-pressed', 'true');
  await pp.locator('#g-follow').click();
  await expect(pp.locator('#g-follow')).toHaveText('Following', { timeout: 10_000 });

  // ---- Creator sees real feedback and analytics, then releases v2 ----
  await cp.goto('/mod/dashboard');
  const row = cp.locator(`[data-dash-game]`, { hasText: title });
  await expect(row).toContainText('Sessions1');
  await expect(row).toContainText('Unique players1');
  await expect(row).toContainText('Comments1');
  await expect(row).toContainText('4.0 (1)');
  await expect(cp.getByTestId('dash-drafts')).toContainText(title);
  await cp.goBack();
  await cp.goto('/mod/studio');
  await cp.getByRole('region', { name: 'Your drafts', exact: true }).locator('.draft', { hasText: title }).locator('.draft-open').click();
  await cp.getByTestId('param-above').count();
  await cp.getByTestId('title').fill(title);
  await cp.getByTestId('publish').click();
  await cp.getByTestId('pub-notes').fill('Calmer storms after player feedback');
  await cp.getByTestId('pub-confirm').click();
  await expect(cp.getByTestId('published')).toBeVisible();
  await cp.goto(gameUrl);
  await expect(cp.getByTestId('versions')).toContainText('Calmer storms after player feedback');
  await expect(cp.getByTestId('versions')).toContainText('First public release');
  await expect(cp.getByTestId('owner-tools')).toBeVisible();

  // ---- Player profile: history, achievements, favourites, followed creators, recommendations ----
  await pp.goto('/mod/me');
  await expect(pp.getByTestId('history')).toContainText(title);
  await expect(pp.locator('[data-achievement="first-play"]')).toHaveClass(/earned/);
  await expect(pp.locator('[data-achievement="voice"]')).toHaveClass(/earned/);
  await expect(pp.getByTestId('following')).toContainText('Creator');
  await pp.goto('/mod');
  await expect(pp.locator('#recommended')).toBeVisible();
  await pp.goto(gameUrl);
  await pp.getByTestId('creator-link').click();
  await expect(pp.getByTestId('profile-name')).toHaveText('Creator');
  await expect(pp.getByTestId('creator-stats')).toContainText('Followers1');

  // ---- Report → admin moderation → audit ----
  await pp.goto(gameUrl);
  await pp.locator('#g-report select').selectOption('spam');
  await pp.locator('#g-report button').click();
  await expect(pp.locator('#g-note')).toContainText('Reported');
  const admin = await newUser(browser, 'Admin', 'admin-e2e@example.com');
  const ap = admin.page;
  await ap.goto('/mod/admin');
  await expect(ap.getByTestId('reports')).toContainText('spam');
  await ap.locator('[data-act$=":hide_game"]').first().click();
  await expect(ap.getByTestId('audit')).toContainText('game.hide');
  await pp.goto(gameUrl);
  await expect(pp.getByTestId('game-error')).toContainText('moderation');
  await cp.goto(gameUrl);
  await expect(cp.getByTestId('moderation-notice')).toContainText('Hidden by moderators');
  await ap.goto(gameUrl);
  await ap.locator('#g-hide').click();
  await expect(ap.locator('#g-note')).toContainText('Moderation updated');
  await pp.goto(gameUrl);
  await expect(pp.getByTestId('game-title')).toHaveText(title);

  // ---- Marketplace in TEST mode ----
  await cp.goto('/mod/shop');
  await expect(cp.getByTestId('payments-mode')).toContainText('TEST MODE');
  await cp.locator('#s-new input[name="title"]').fill(`Neon pack ${stamp}`);
  await cp.locator('#s-new button').click();
  await expect(cp.locator('#s-note')).toContainText('creator $1.69, MOD $0.30');
  await pp.goto('/mod/shop');
  await pp.locator('article', { hasText: `Neon pack ${stamp}` }).locator('[data-buy]').click();
  await expect(pp.locator('#s-note')).toContainText('TEST MODE — no money was charged');
  await cp.goto('/mod/dashboard');
  await expect(cp.getByTestId('earnings')).toContainText('$1.69');

  // ---- Account deletion ----
  await pp.goto('/mod/me');
  await expect(pp.locator('#p-delete')).toBeHidden();
  await pp.getByRole('tab', { name: 'Settings' }).click();
  await expect(pp).toHaveURL(/\/mod\/me#settings$/);
  await pp.locator('#p-delete input').fill('a-long-enough-password');
  await pp.locator('#p-delete button').click();
  const confirmDelete = pp.getByRole('alertdialog', { name: 'Delete your MOD account?' });
  await expect(pp.getByTestId('confirm-cancel')).toBeFocused();
  await pp.keyboard.press('Escape');
  await expect(confirmDelete).toBeHidden();
  await expect(pp).toHaveURL(/\/mod\/me/);
  await pp.locator('#p-delete button').click();
  await confirmDelete.getByTestId('confirm-delete').click();
  await expect(pp).toHaveURL(/\/mod\?deleted=1/);
  await expect(pp.locator('#account-link')).toHaveText('Sign in');
  await cp.goto(gameUrl);
  await expect(cp.getByTestId('comments')).not.toContainText('Great storms');
  await expect(cp.getByTestId('game-stats')).toContainText('Sessions1');
  for (const c of [creator, player, admin]) await c.ctx.close();
});

test('guests browse and play without an account; private previews and authorization hold in the UI', async ({ browser }) => {
  test.setTimeout(120_000);
  const owner = await newUser(browser, 'Owner');
  await owner.page.goto('/mod/studio');
  await owner.page.getByTestId('new-arcade').click();
  await owner.page.getByTestId('title').fill(`Hidden Run ${stamp}`);
  await owner.page.getByTestId('publish').click();
  await owner.page.getByTestId('pub-visibility').selectOption('private');
  await owner.page.getByTestId('pub-confirm').click();
  const url = (await owner.page.getByTestId('game-page').getAttribute('href'))!;
  await owner.page.goto(url);
  const previewLink = await owner.page.getByTestId('preview-link').innerText();
  const guestCtx = await browser.newContext();
  const guest = await guestCtx.newPage();
  await guest.goto(url);
  await expect(guest.getByTestId('game-error')).toContainText('private');
  await guest.goto(previewLink.replace(/^https?:\/\/[^/]+/, ''));
  await expect(guest.getByTestId('game-title')).toHaveText(`Hidden Run ${stamp}`);
  await expect(guest.getByText('Playing as a guest is fine')).toBeVisible();
  await guest.getByTestId('play-button').click();
  await closeTutorial(guest);
  await guest.locator('#arc-start').click();
  await expect(guest.locator('#g-result')).toBeVisible({ timeout: 90_000 });
  await owner.page.goto('/mod/dashboard');
  await expect(owner.page.locator('[data-dash-game]', { hasText: `Hidden Run ${stamp}` })).toContainText('Unique players1');
  await guest.goto('/mod/dashboard');
  await expect(guest.locator('main')).toContainText('Sign in');
  await guest.goto('/mod/admin');
  await expect(guest.getByTestId('admin-error')).toBeVisible();
  await guestCtx.close(); await owner.ctx.close();
});
