import { existsSync, readFileSync } from 'node:fs';
import * as z from 'zod';
import { AppError } from './errors.ts';

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const bool = z.preprocess((v) => {
  const s = emptyToUndefined(v);
  if (s === undefined) return undefined;
  if (typeof s === 'string') return ['1', 'true', 'yes', 'on'].includes(s.toLowerCase());
  return s;
}, z.boolean().optional());

const schema = z
  .object({
    NODE_ENV: z.preprocess(emptyToUndefined, z.enum(['development', 'test', 'production']).default('development')),
    HOST: z.preprocess(emptyToUndefined, z.string().default('127.0.0.1')),
    PORT: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).max(65535).default(3000)),
    LOG_LEVEL: z.preprocess(emptyToUndefined, z.enum(['debug', 'info', 'warn', 'error', 'silent']).optional()),
    DATABASE_URL: z.preprocess(emptyToUndefined, z.string().regex(/^postgres(ql)?:\/\//, 'must be a postgres:// URL').optional()),
    DB_AUTO_MIGRATE: bool,
    STORAGE_DIR: z.preprocess(emptyToUndefined, z.string().optional()),
    CG_API_KEY: z.preprocess(emptyToUndefined, z.string().min(8).optional()),
    CG_PLAN: z.preprocess(emptyToUndefined, z.enum(['pro', 'demo']).default('pro')),
    CG_DAILY_BUDGET: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(1_000_000).default(500)),
    CG_MONTHLY_CREDITS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(100_000_000).default(10_000)),
    CG_RATE_LIMIT_PER_MINUTE: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(10_000).default(30)),
    CG_RETENTION_HOURS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(24, 'must not exceed 24 (CoinGecko API terms §6.1.1)').default(24)),
    CG_HISTORY_MAX_DAYS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(2).max(3650).default(365)),
    CG_BATCH_WINDOW_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).max(1000).default(15)),
    SOLANA_RPC_URL: z.preprocess(emptyToUndefined, z.url().default('https://api.mainnet-beta.solana.com')),
    ALLOW_ANONYMOUS_PUBLISH: bool,
    TRUST_PROXY: bool,
    PAYMENTS_MODE: z.preprocess(emptyToUndefined, z.enum(['disabled', 'test', 'devnet']).default('disabled')),
    SOLANA_DEVNET_RPC_URL: z.preprocess(emptyToUndefined, z.url().default('https://api.devnet.solana.com')),
    SOLANA_MAINNET_READ_RPC_URL: z.preprocess(emptyToUndefined, z.url().default('https://api.mainnet-beta.solana.com')),
    MOD_TREASURY_DEVNET: z.preprocess(emptyToUndefined, z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, 'must be a base58 Solana address').optional()),
    DEVNET_LAMPORTS_PER_CENT: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(1_000_000).default(10_000)),
    ATTESTOR_PRIVATE_KEY: z.preprocess(emptyToUndefined, z.string().max(4000).optional()),
    SOLANA_MAINNET_PAYMENTS: z.preprocess(emptyToUndefined, z.string().optional()),
    PUBLIC_ORIGIN: z.preprocess(emptyToUndefined, z.url().optional()),
    ADMIN_EMAILS: z.preprocess(emptyToUndefined, z.string().max(2000).default('')),
    SESSION_TTL_HOURS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(24 * 90).default(24 * 7)),
    // Licensing gate (CoinGecko API terms §6.2): storing or deriving persistent records from provider data
    // (locked live/historical challenges, their input hashes and derived parameters) stays off until confirmed.
    MARKET_DATA_LICENSE: z.preprocess(emptyToUndefined, z.enum(['unconfirmed', 'confirmed']).default('unconfirmed')),
    METRICS_TOKEN: z.preprocess(emptyToUndefined, z.string().min(24, 'must be at least 24 characters').max(200).optional()),
    ALERT_WEBHOOK_URL: z.preprocess(emptyToUndefined, z.url().refine((u) => u.startsWith('https://'), 'must be an https:// URL').optional()),
    API_RATE_LIMIT_PER_MINUTE: z.preprocess(emptyToUndefined, z.coerce.number().int().min(10).max(100_000).default(600)),
  })
  .superRefine((env, ctx) => {
    // Release gate: mainnet financial functionality cannot be enabled in this build.
    if (env.SOLANA_MAINNET_PAYMENTS !== undefined)
      ctx.addIssue({ code: 'custom', path: ['SOLANA_MAINNET_PAYMENTS'], message: 'is not supported: mainnet payments stay disabled until security review, legal approval, payment compliance and a program audit are complete (see docs/SOLANA.md)' });
    if (env.PAYMENTS_MODE === 'devnet' && !env.MOD_TREASURY_DEVNET)
      ctx.addIssue({ code: 'custom', path: ['MOD_TREASURY_DEVNET'], message: 'is required when PAYMENTS_MODE=devnet (public address only)' });
    if (env.NODE_ENV === 'production' && env.PAYMENTS_MODE !== 'disabled')
      ctx.addIssue({ code: 'custom', path: ['PAYMENTS_MODE'], message: 'must be disabled in production until payment, legal and security requirements are met' });
    if (env.NODE_ENV === 'production' && !env.DATABASE_URL)
      ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'is required in production' });
    if (env.NODE_ENV === 'production' && !env.PUBLIC_ORIGIN)
      ctx.addIssue({ code: 'custom', path: ['PUBLIC_ORIGIN'], message: 'is required in production (the https:// origin users reach; used for wallet sign-in messages)' });
    if (env.NODE_ENV === 'production' && env.PUBLIC_ORIGIN && !env.PUBLIC_ORIGIN.startsWith('https://'))
      ctx.addIssue({ code: 'custom', path: ['PUBLIC_ORIGIN'], message: 'must be https:// in production' });
    if (env.NODE_ENV === 'production' && env.DATABASE_URL && !env.ATTESTOR_PRIVATE_KEY)
      ctx.addIssue({ code: 'custom', path: ['ATTESTOR_PRIVATE_KEY'], message: 'is required in production (ed25519 PKCS#8 PEM)' });
  });

export type RawEnv = z.infer<typeof schema>;

export interface Env {
  marketDataLicense: 'unconfirmed' | 'confirmed';
  metricsToken: string | undefined;
  alertWebhookUrl: string | undefined;
  apiRatePerMinute: number;
  nodeEnv: RawEnv['NODE_ENV'];
  host: string;
  port: number;
  logLevel: NonNullable<RawEnv['LOG_LEVEL']>;
  databaseUrl: string | undefined;
  autoMigrate: boolean;
  storageDir: string | undefined;
  coingecko: { apiKey: string | undefined; plan: 'pro' | 'demo'; dailyBudget: number; monthlyCredits: number; ratePerMinute: number; retentionMs: number; historyMaxDays: number; batchWindowMs: number };
  solanaRpcUrl: string;
  allowAnonymousPublish: boolean;
  trustProxy: boolean;
  sessionTtlMs: number;
  paymentsMode: 'disabled' | 'test' | 'devnet';
  solana: { devnetRpcUrl: string; mainnetReadRpcUrl: string; treasuryDevnet: string | undefined; lamportsPerCent: number; attestorPrivateKey: string | undefined; publicOrigin: string | undefined };
  adminEmails: string[];
  isProduction: boolean;
}

/** Validate process environment. Throws a single AppError listing every problem. */
export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    throw new AppError('VALIDATION_FAILED', `Invalid environment: ${details.map((d) => `${d.path} ${d.message}`).join('; ')}`, { details });
  }
  const e = parsed.data;
  const isProduction = e.NODE_ENV === 'production';
  return {
    nodeEnv: e.NODE_ENV,
    host: e.HOST,
    port: e.PORT,
    logLevel: e.LOG_LEVEL ?? (e.NODE_ENV === 'test' ? 'warn' : 'info'),
    databaseUrl: e.DATABASE_URL,
    autoMigrate: e.DB_AUTO_MIGRATE ?? !isProduction,
    storageDir: e.STORAGE_DIR,
    coingecko: {
      apiKey: e.CG_API_KEY, plan: e.CG_PLAN, dailyBudget: e.CG_DAILY_BUDGET, monthlyCredits: e.CG_MONTHLY_CREDITS,
      ratePerMinute: e.CG_RATE_LIMIT_PER_MINUTE, retentionMs: e.CG_RETENTION_HOURS * 3_600_000, historyMaxDays: e.CG_HISTORY_MAX_DAYS, batchWindowMs: e.CG_BATCH_WINDOW_MS,
    },
    solanaRpcUrl: e.SOLANA_RPC_URL,
    allowAnonymousPublish: e.ALLOW_ANONYMOUS_PUBLISH ?? !isProduction,
    trustProxy: e.TRUST_PROXY ?? false,
    sessionTtlMs: e.SESSION_TTL_HOURS * 3_600_000,
    paymentsMode: e.PAYMENTS_MODE,
    solana: { devnetRpcUrl: e.SOLANA_DEVNET_RPC_URL, mainnetReadRpcUrl: e.SOLANA_MAINNET_READ_RPC_URL, treasuryDevnet: e.MOD_TREASURY_DEVNET, lamportsPerCent: e.DEVNET_LAMPORTS_PER_CENT, attestorPrivateKey: e.ATTESTOR_PRIVATE_KEY, publicOrigin: e.PUBLIC_ORIGIN },
    marketDataLicense: e.MARKET_DATA_LICENSE,
    metricsToken: e.METRICS_TOKEN,
    alertWebhookUrl: e.ALERT_WEBHOOK_URL,
    apiRatePerMinute: e.API_RATE_LIMIT_PER_MINUTE,
    adminEmails: e.ADMIN_EMAILS.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean),
    isProduction,
  };
}

/** v0.2-compatible .env loader: never overrides variables already set in the process. */
export function loadDotEnv(file: string, target: Record<string, string | undefined> = process.env): void {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (m && target[m[1]!] === undefined) target[m[1]!] = m[2]!.trim().replace(/^(['"])(.*)\1$/, '$2');
  }
}
