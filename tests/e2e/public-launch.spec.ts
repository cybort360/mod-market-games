import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Browser } from '@playwright/test';

// Independent clients behind the test reverse-proxy boundary avoid sharing one sign-in budget.
let clientId = 10;
const clientOptions = () => ({ extraHTTPHeaders: { 'X-Forwarded-For': `198.18.0.${clientId++}` } });

async function signup(browser: Browser, suffix: string) {
  const context = await browser.newContext(clientOptions()); const page = await context.newPage();
  const email = `launch-${suffix}-${Date.now()}@example.test`;
  await page.goto('/mod/signup');
  await page.getByLabel('Display name').fill('Launch Creator');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('launch-original-password');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.locator('#account-link')).toContainText('Launch Creator');
  return { context, page, email };
}

test('public entry points, policies, recovery and unknown links work on mobile and desktop', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [393, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/mod');
    await expect(page.getByRole('link', { name: 'Start creating', exact: true })).toHaveAttribute('href', '/mod/studio');
    await expect(page.getByRole('link', { name: 'Play games', exact: true })).toHaveAttribute('href', '#originals');
    await page.screenshot({ path: `/tmp/mod-launch-home-${width}.png`, fullPage: true });
    for (const route of ['terms', 'privacy', 'help', 'recover']) {
      await page.goto(`/mod/${route}`);
      await expect(page.locator('h1')).toBeVisible();
      const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
      expect(scan.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    }
  }
  await page.goto('/mod/missing-page'); await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('password recovery revokes an older browser session and rejects reuse', async ({ browser }) => {
  const { context, page, email } = await signup(browser, 'security');
  const older = await browser.newContext(clientOptions()); const oldPage = await older.newPage();
  await oldPage.goto('/mod/account'); await oldPage.getByLabel('Email', { exact: true }).fill(email);
  await oldPage.getByLabel('Password', { exact: true }).fill('launch-original-password');
  await oldPage.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(oldPage.locator('#account-link')).toContainText('Launch Creator');
  await page.goto('/mod/me#settings');
  await page.getByLabel('Current password', { exact: true }).fill('launch-original-password');
  await page.getByRole('button', { name: 'Update security and generate code' }).click();
  await expect(page.locator('#recovery-result')).toBeVisible();
  const code = (await page.locator('#recovery-value').textContent())!;
  await oldPage.reload(); await expect(oldPage.locator('#account-link')).toHaveText('Sign in');
  const reset = await browser.newContext(clientOptions()); const rp = await reset.newPage();
  await rp.goto('/mod/recover'); await rp.getByLabel('Email', { exact: true }).fill(email);
  await rp.getByLabel('Recovery code', { exact: true }).fill(code);
  await rp.getByLabel('New password', { exact: true }).fill('launch-replacement-password');
  await rp.getByRole('button', { name: 'Reset password' }).click();
  await expect(rp.locator('#account-link')).toContainText('Launch Creator');
  await page.reload(); await expect(page.locator('#account-link')).toHaveText('Sign in');
  await rp.goto('/mod/recover'); await rp.getByLabel('Email', { exact: true }).fill(email);
  await rp.getByLabel('Recovery code', { exact: true }).fill(code);
  await rp.getByLabel('New password', { exact: true }).fill('launch-another-password');
  await rp.getByRole('button', { name: 'Reset password' }).click();
  await expect(rp.locator('form [role=status]')).toContainText('Email or recovery code is incorrect');
  await context.close(); await older.close(); await reset.close();
});

test('cloud drafts survive another device, preserve remix ancestry, and retry failed saves', async ({ browser }) => {
  test.skip(!process.env.E2E_DATABASE_URL, 'requires isolated PostgreSQL');
  const { context, page, email } = await signup(browser, 'drafts');
  await page.goto('/mod/studio'); await page.getByTestId('template-1').click();
  const title = `Launch Flight ${Date.now()}`;
  await page.getByTestId('title').fill(title);
  await expect(page.getByTestId('cloud-save')).toContainText('Saved to your account');
  await page.getByTestId('publish').click(); await page.getByTestId('pub-confirm').click();
  await expect(page.getByTestId('published')).toBeVisible();
  const link = await page.getByTestId('published').locator('a').first().getAttribute('href');
  const id = link!.split('/').pop()!;
  await page.goto(`/mod/studio?remix=${id}`);
  await expect(page.getByTestId('remix-of')).toContainText(title);
  const remixTitle = `${title} remix`;
  await expect(page.getByTestId('cloud-save')).toContainText('Saved to your account');
  const other = await browser.newContext(clientOptions()); const op = await other.newPage();
  await op.goto('/mod/account'); await op.getByLabel('Email', { exact: true }).fill(email);
  await op.getByLabel('Password', { exact: true }).fill('launch-original-password');
  await op.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(op.locator('#account-link')).toContainText('Launch Creator');
  const cloud = op.getByRole('region', { name: 'Cloud drafts', exact: true });
  await cloud.getByRole('button').filter({ hasText: remixTitle }).click();
  await expect(op.getByTestId('remix-of')).toContainText(title);
  await op.route('**/api/drafts/*', (route) => route.abort());
  await op.getByTestId('title').fill(`${remixTitle} offline`);
  await expect(op.getByTestId('cloud-save')).toContainText('Cloud save failed');
  await op.unroute('**/api/drafts/*');
  await op.getByRole('button', { name: 'Retry cloud save' }).click();
  await expect(op.getByTestId('cloud-save')).toContainText('Saved to your account');
  await context.close(); await other.close();
});


test('production publishing sends guests through sign-in and returns to the preserved draft', async ({ page }) => {
  const config = await (await page.request.get('/api/config')).json();
  test.skip(config.anonymousPublishing || !config.community, 'production account-required mode');
  await page.goto('/mod');
  await expect(page.locator('nav').getByRole('link', { name: 'Shop', exact: true })).toHaveCount(0);
  await page.goto('/mod/studio?guided=liquidity');
  const title = `Guest Return ${Date.now()}`;
  await page.getByTestId('title').fill(title);
  await expect(page.getByTestId('autosave')).toContainText('Draft saved');
  await page.getByTestId('publish').click();
  await expect(page.locator('#login')).toBeVisible();
  await page.getByTestId('auth-switch').getByRole('link', { name: 'Create an account' }).click();
  await page.getByLabel('Display name').fill('Guest Creator');
  await page.getByLabel('Email', { exact: true }).fill(`guest-return-${Date.now()}@example.test`);
  await page.getByLabel('Password', { exact: true }).fill('guest-return-password');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await expect(page.getByTestId('title')).toHaveValue(title);
  await page.getByTestId('publish').click(); await page.getByTestId('pub-confirm').click();
  await expect(page.getByTestId('published')).toBeVisible();
});
