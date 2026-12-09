import { defineConfig, devices } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Visual regression + accessibility checks against a fresh file-store server (sandbox data only).
// Baselines are per platform (font rasterisation differs between macOS and Linux), so this suite
// runs locally via `npm run test:visual`; refresh baselines with `npm run test:visual -- --update-snapshots`.
const port = Number(process.env.VISUAL_PORT ?? 3150);
const storage = mkdtempSync(join(tmpdir(), 'mod-visual-'));

export default defineConfig({
  testDir: 'tests/visual',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  expect: { toHaveScreenshot: { maxDiffPixels: 200, animations: 'disabled', caret: 'hide', scale: 'css' } },
  snapshotPathTemplate: '{testDir}/__screenshots__/{platform}/{projectName}/{arg}{ext}',
  use: { baseURL: `http://127.0.0.1:${port}`, trace: 'retain-on-failure', timezoneId: 'UTC', locale: 'en-GB' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'node src/server/main.ts',
    url: `http://127.0.0.1:${port}/api/config`,
    reuseExistingServer: false,
    env: { PORT: String(port), HOST: '127.0.0.1', STORAGE_DIR: storage, CG_API_KEY: '', DATABASE_URL: '', PAYMENTS_MODE: 'test', NODE_ENV: 'test', LOG_LEVEL: 'warn' },
  },
});
