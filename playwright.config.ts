import { defineConfig, devices } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// E2E runs against an isolated server instance with throwaway file storage,
// so browser tests never touch a developer's local publications.
const port = Number(process.env.E2E_PORT ?? 3100);
const storage = mkdtempSync(join(tmpdir(), 'mod-e2e-'));

export default defineConfig({
  testDir: 'tests/e2e',
  testIgnore: ['solana.spec.ts'], // runs via playwright.solana.config.ts (devnet mode + mock RPC)
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${port}`, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: process.env.E2E_SERVER_CMD ?? 'node src/server/main.ts',
    url: `http://127.0.0.1:${port}/api/config`,
    reuseExistingServer: false,
    env: { PORT: String(port), HOST: '127.0.0.1', STORAGE_DIR: storage, CG_API_KEY: '', DATABASE_URL: process.env.E2E_DATABASE_URL ?? '', PAYMENTS_MODE: 'test', TRUST_PROXY: 'true', ADMIN_EMAILS: 'admin-e2e@example.com', NODE_ENV: 'test', LOG_LEVEL: 'warn' },
  },
});
