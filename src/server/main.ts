import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDotEnv, loadEnv, type Env } from '../platform/env.ts';
import { createLogger } from '../platform/logger.ts';
import { openRepository } from '../persistence/index.ts';
import { makeSolanaProbe } from '../market/solana.ts';
import { createIngestion } from '../market/ingestion/ingestion.ts';
import { createCoinGeckoSource } from '../market/ingestion/source.ts';
import { createRecorder } from '../market/ingestion/recorder.ts';
import { createMarketEngine } from '../market/engine.ts';
import { createSnapshotService } from '../market/service.ts';
import { createCaptureService } from '../market/captures.ts';
import { createCompetitionService } from '../competition/service.ts';
import { createCommunityService } from '../community/service.ts';
import { createApp } from './app.ts';
import { createChainReader } from '../solana/rpc.ts';
import { createSolanaService } from '../solana/service.ts';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
loadDotEnv(path.join(root, '.env'));

let env: Env;
try {
  env = loadEnv();
} catch (e) {
  process.stderr.write(`${(e as Error).message}\n`);
  process.exit(1);
}
const log = createLogger({ level: env.logLevel, bindings: { service: 'mod' } });
if (env.isProduction && env.coingecko.apiKey && env.coingecko.plan === 'demo') log.warn('licensing.demo_plan', { message: 'CoinGecko Demo plan is not licensed for commercial production use; use a paid plan or confirm terms with CoinGecko.' });
if (env.marketDataLicense !== 'confirmed') log.info('licensing.gate', { message: 'MARKET_DATA_LICENSE=unconfirmed: live/historical locked challenges are disabled; daily challenges use sandbox data.' });
const { repo, pool } = await openRepository(env, root, log);
const cg = env.coingecko;
const ingestion = createIngestion({ key: cg.apiKey, plan: cg.plan, dailyBudget: cg.dailyBudget, monthlyCredits: cg.monthlyCredits, ratePerMinute: cg.ratePerMinute, retentionMs: cg.retentionMs, log: log.child({ component: 'coingecko' }) });
const source = cg.apiKey ? createCoinGeckoSource(ingestion, { batchWindowMs: cg.batchWindowMs, retentionMs: cg.retentionMs }) : null;
const recorder = createRecorder({ now: Date.now, retentionMs: cg.retentionMs });
const engine = createMarketEngine({ source, recorder, historyMaxDays: cg.historyMaxDays, log: log.child({ component: 'market' }) });
const persistProviderData = env.marketDataLicense === 'confirmed';
const captures = createCaptureService(repo, engine, { retentionMs: cg.retentionMs, persistProviderData });
const market = { ingestion, source, engine, snapshots: createSnapshotService(source), captures, competition: createCompetitionService(repo, captures, { liveAvailable: engine.liveConfigured && persistProviderData }) };
const solana = makeSolanaProbe({ url: env.solanaRpcUrl });
const community = pool ? createCommunityService(pool, { paymentsMode: env.paymentsMode, adminEmails: env.adminEmails }) : null;
/** The attestor key is MOD's platform key (never a user key). Dev servers keep a generated key in .storage. */
function attestorPem(): string {
  if (env.solana.attestorPrivateKey) return env.solana.attestorPrivateKey.replace(/\\n/g, '\n');
  if (env.nodeEnv === 'production') throw new Error('ATTESTOR_PRIVATE_KEY is required in production');
  const file = path.join(root, '.storage', 'attestor-dev.pem');
  if (!existsSync(file)) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, generateKeyPairSync('ed25519').privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
  }
  return readFileSync(file, 'utf8');
}
const chain = pool ? createSolanaService(pool, createChainReader({ devnetUrl: env.solana.devnetRpcUrl, mainnetUrl: env.solana.mainnetReadRpcUrl, log: log.child({ component: 'solana' }) }), {
  origin: env.solana.publicOrigin, paymentsMode: env.paymentsMode, treasury: env.solana.treasuryDevnet, lamportsPerCent: env.solana.lamportsPerCent, attestorPem: attestorPem(),
}) : null;
const server = createApp({ env, root, log, repo, market, solana, community, chain });

server.listen(env.port, env.host, () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : env.port;
  log.info('server.ready', { url: `http://${env.host}:${port}`, storage: repo.kind, liveData: engine.liveConfigured, env: env.nodeEnv });
  if (env.logLevel !== 'silent' && process.stdout.isTTY) process.stdout.write(`\nMOD ready at http://${env.host}:${port} · storage ${repo.kind} · live data ${engine.liveConfigured ? 'enabled' : 'not configured'}\n\n`);
});

let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  log.info('server.shutdown', { signal });
  server.close();
  server.closeIdleConnections();
  await repo.close().catch(() => {});
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
