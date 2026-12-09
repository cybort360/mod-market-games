// AUTHENTICATED CoinGecko verification — real API calls with your key, nothing synthetic.
//   CG_API_KEY=… CG_PLAN=demo|pro npm run coingecko:check
// Evaluates every built-in Market Object in live mode through MOD's own gateway (budgets, batching,
// retention), resolves the three flagship games, and prints provider, retrieval time and status.
// Exits 1 if no key is set or if no reading succeeds. Never falls back to sandbox data.
import { loadDotEnv, loadEnv } from '../src/platform/env.ts';
import { createLogger } from '../src/platform/logger.ts';
import { createIngestion } from '../src/market/ingestion/ingestion.ts';
import { createCoinGeckoSource } from '../src/market/ingestion/source.ts';
import { createRecorder } from '../src/market/ingestion/recorder.ts';
import { createMarketEngine } from '../src/market/engine.ts';
import { builtinObjects } from '../src/market/sdk/builtins.ts';
import { templates } from '../src/spec/templates.ts';

loadDotEnv('.env');
const env = loadEnv();
const cg = env.coingecko;
if (!cg.apiKey) { console.error('CG_API_KEY is not set: the authenticated integration cannot be verified (sandbox data is never used here).'); process.exit(1); }
const ingestion = createIngestion({ key: cg.apiKey, plan: cg.plan, dailyBudget: cg.dailyBudget, monthlyCredits: cg.monthlyCredits, ratePerMinute: cg.ratePerMinute, retentionMs: cg.retentionMs, log: createLogger({ level: 'warn' }) });
const source = createCoinGeckoSource(ingestion, { batchWindowMs: cg.batchWindowMs, retentionMs: cg.retentionMs });
const engine = createMarketEngine({ source, recorder: createRecorder({ now: Date.now }), historyMaxDays: cg.historyMaxDays });

const readings = await engine.evaluate(builtinObjects, { mode: 'live' });
let ok = 0;
console.log(`plan=${cg.plan}  (live readings; values shown are what players would receive)\n`);
for (const r of readings) {
  if (r.status === 'ok') ok++;
  const src = r.sources.map((s) => `${s.provider}@${s.retrievedAt ?? '—'}`).join(', ');
  console.log(`${r.status === 'ok' ? '✔' : '✖'} ${r.objectId.padEnd(46)} raw=${String(r.raw ?? '—').padEnd(14)} out=${String(r.output ?? '—').padEnd(8)} ${src}${r.status === 'ok' ? '' : `  ${r.reasons.join('; ')}`}`);
}
for (const t of templates) {
  const res = await engine.resolveSpec(t, { mode: 'live' });
  console.log(`\n${t.title}: ${res.bindings.map((b) => `${b.target}=${b.value === null ? 'unavailable' : b.value.toFixed(1)}`).join('  ')}`);
}
const st = ingestion.status();
console.log(`\nupstream credits used today: ${st.budget.dailyUsed}/${st.budget.dailyLimit}; this month: ${st.budget.monthlyUsed}/${st.budget.monthlyLimit}; backoff: ${st.backoff.length ? st.backoff.map((b) => `${b.group}:${b.code}`).join(',') : 'none'}`);
console.log(ok ? `\n${ok}/${readings.length} live readings succeeded.` : '\nNo live reading succeeded — check the key, plan and network.');
process.exit(ok ? 0 : 1);
