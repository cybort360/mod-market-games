import { defineConfig, devices } from '@playwright/test';

// Solana browser tests: a devnet-mode MOD server (PostgreSQL) wired to a local MOCK Solana RPC.
// The browser uses an injected Wallet Standard test wallet (tests/e2e/test-wallet.init.js).
// Run: E2E_DATABASE_URL=postgres://… npx playwright test -c playwright.solana.config.ts
const port = Number(process.env.E2E_SOLANA_PORT ?? 3200);
const rpcPort = port + 1;
export const MOCK_RPC = `http://127.0.0.1:${rpcPort}`;

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: ['solana.spec.ts'],
  timeout: 120_000,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://127.0.0.1:${port}`, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    { command: `node tests/support/solana-rpc-mock.ts ${rpcPort}`, url: `${MOCK_RPC}/devnet`, reuseExistingServer: false },
    {
      command: 'node src/server/main.ts',
      url: `http://127.0.0.1:${port}/api/config`,
      reuseExistingServer: false,
      env: {
        PORT: String(port), HOST: '127.0.0.1', CG_API_KEY: '', DATABASE_URL: process.env.E2E_DATABASE_URL ?? '', NODE_ENV: 'test', LOG_LEVEL: 'warn',
        PAYMENTS_MODE: 'devnet', MOD_TREASURY_DEVNET: 'GokivDYuQXPZCWRkwMhdH2h91KpDQXBEmpgBgs55bnpH',
        SOLANA_DEVNET_RPC_URL: `${MOCK_RPC}/devnet`, SOLANA_MAINNET_READ_RPC_URL: `${MOCK_RPC}/mainnet`,
      },
    },
  ],
});
