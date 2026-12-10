// Network layer: the only client module that talks to the server.
import type { MarketSnapshot, Scenario, SnapshotSource, DataMode } from '../market/types.ts';
import type { GameSpec } from '../spec/schema.ts';
import type { Reading } from '../market/sdk/evaluate.ts';
import type { DatasetInfo, MetricInfo } from '../market/sdk/catalog.ts';
import type { MarketObject, ModeOptions } from '../market/sdk/schema.ts';

export type { Reading, ModeOptions, MarketObject };
export interface Binding { target: string; kind: 'object' | 'inline'; objectId: string; low: number; high: number; value: number | null; reading: Reading }
export interface Timeline { start: string; end: string; days: { date: string; params: Record<string, number | null>; unavailable: string[] }[]; bindings: Binding[]; resolvedAt: string }
export interface Resolution { mode: ModeOptions; params: Record<string, number | null>; bindings: Binding[]; resolvedAt: string }
export interface Challenge { play: { difficulty: string; options: Record<string, string> }; seed: number; id: string; createdAt: string; mode: ModeOptions; spec: GameSpec; params: Record<string, number>; readings: { target: string; kind: string; low: number; high: number; value: number; reading: Omit<Reading, 'raw'> }[]; raw: Record<string, number | null> | null; rawExpiresAt: string | null; rawRetained: boolean; inputHash: string }
export interface Catalog {
  datasets: DatasetInfo[]; metrics: MetricInfo[]; objects: MarketObject[];
  attribution: Record<'coingecko' | 'geckoterminal', { text: string; href: string }>;
  suggestions: { coins: string[]; categories: string[] };
  modes: { live: boolean; historical: boolean; sandbox: boolean; historyMaxDays: number };
}

export interface PublicUser { id: string; displayName: string }
export interface Publication { id: string; createdAt: string; parent: string | null; spec: GameSpec; owner: PublicUser | null; gameId?: string | null }
export interface ServerConfig { community: boolean; solana?: boolean; paymentsMode: 'disabled' | 'test' | 'devnet'; liveConfigured: boolean; historicalAvailable: boolean; historyMaxDays: number; anonymousPublishing: boolean; storage: string }

export interface GameCard { id: string; slug: string; title: string; archetype: string; category: string; tags: string[]; visibility: string; moderation: string; featured: boolean; editorPick: boolean; priceCents: number; currentVersion: string | null; remixOf: string | null; description: string; tagline: string | null; cover: string | null; accent: string | null; theme: string; owner: { handle: string; displayName: string } | null; publishedAt: string | null; updatedAt: string; stats: { plays: number; plays7d: number; players: number; rating: number | null; ratings: number; favourites: number } }
export interface Discover { featured: GameCard[]; editorPicks: GameCard[]; trending: GameCard[]; recent: GameCard[]; categories: { category: string; n: number }[]; recommended: GameCard[]; recommendationBasis: string | null }
export type GameDetails = GameCard & { spec: GameSpec; instructions: { title: string; body: string }[]; integrations: { target: string; label: string; marketRole: string; source: string }[]; ruleInputs: string[]; rulesCount: number; versions: { id: string; createdAt: string; notes: string; title: string }[]; stats: GameCard['stats'] & { sessionsStarted: number; sessionsFinished: number; wins: number; winRate: number | null; avgScore: number | null; avgDurationSec: number | null; uniquePlayers: number; memberPlayers: number; ratingDistribution: Record<string, number> }; comments: { id: string; body: string; hidden: boolean; createdAt: string; author: { handle: string; displayName: string }; mine: boolean }[]; related: GameCard[]; products: { id: string; kind: string; title: string; price_cents: number; description: string }[]; me: { rating: number | null; favourite: boolean; followsCreator: boolean; isOwner: boolean; canModerate: boolean; entitled: boolean } | null; moderationNotice: string | null; previewToken?: string; remixSource: { slug: string; title: string; owner: { handle: string; displayName: string } | null } | null };

export interface SolanaStatus { paymentsMode: string; paymentNetwork: string | null; mainnetPayments: string; treasury: string | null; attestor: string; memoProgram: string; lamportsPerCent: number; splits: Record<string, number> }
export interface WalletIdentity { address: string; linkedAt: string; verifiedBy: string; explorer: string }
export interface ChainLink { kind: string; address: string; ownerProgram: string; details: Record<string, unknown>; cluster: string; verifiedAt?: string; explorer?: string }
export interface Provenance { versionId: string; specHash: string; signature: string; signer: string; slot: string; verifiedAt: string; explorer: string }
export interface Attestation { id: string; payload: Record<string, unknown>; payloadHash: string; signature: string; attestor: string; anchored: string | null; anchorMemo?: string }
export interface PaymentIntent { id: string; kind: string; network: string; payer: string; recipients: { role: string; address: string; lamports: string }[]; totalLamports: string; totalSol: number; platformFeePercent: number; memo: string; memoProgram: string; expiresAt: string; disclosure: string }

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: { path: string; message: string }[];
  constructor(status: number, code: string, message: string, details: { path: string; message: string }[] = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try { r = await fetch(path, { credentials: 'same-origin', signal: AbortSignal.timeout(30_000), ...init }); }
  catch { throw new ApiError(0, 'NETWORK_ERROR', 'Connection lost or request timed out. Check your connection and try again.'); }
  let data: unknown;
  try {
    data = await r.json();
  } catch {
    throw new ApiError(r.status, 'INVALID_RESPONSE', `Unexpected server response (${r.status})`);
  }
  if (!r.ok) {
    const e = data as { error?: string; code?: string; details?: { path: string; message: string }[] };
    throw new ApiError(r.status, e.code ?? 'UNKNOWN', e.error ?? 'Request failed', e.details);
  }
  return data as T;
}
const post = <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

let configCache: Promise<ServerConfig> | undefined;
export const api = {
  config: () => (configCache ??= request<ServerConfig>('/api/config').catch((e) => { configCache = undefined; throw e; })),
  /** Resolves when the optional Solana layer is available on this server; rejects otherwise (no request made to Solana routes). */
  solanaOn: async () => { if (!(await api.config()).solana) throw new Error('Solana features are not enabled on this server'); },
  snapshot: (source: SnapshotSource, mode: DataMode, scenario: Scenario) => request<MarketSnapshot>(`/api/market?${new URLSearchParams({ source, mode, scenario })}`),
  solanaSlot: () => request<{ slot: number; asOf: string }>('/api/solana'),
  publications: () => request<Publication[]>('/api/publications'),
  publication: (id: string, preview?: string | null) => request<Publication>(`/api/publications/${encodeURIComponent(id)}${preview ? `?preview=${encodeURIComponent(preview)}` : ''}`),
  publish: (spec: GameSpec, parent: string | null) => post<Publication>('/api/publications', { spec, parent }),
  updateSecurity: (currentPassword: string, password?: string) => post<{ recoveryCode: string }>('/api/auth/security', { currentPassword, ...(password ? { password } : {}) }),
  recover: (email: string, recoveryCode: string, password: string) => post('/api/auth/recover', { email, recoveryCode, password }),
  me: () => request<{ user: PublicUser | null; handle?: string; role?: string }>('/api/auth/me'),
  // ---- Distribution platform ----
  discover: () => request<Discover>('/api/discover'),
  search: (params: Record<string, string>) => request<{ results: GameCard[] }>(`/api/games?${new URLSearchParams(params)}`),
  game: (slug: string, preview?: string | null) => request<GameDetails>(`/api/games/${encodeURIComponent(slug)}${preview ? `?preview=${encodeURIComponent(preview)}` : ''}`),
  createGame: (spec: GameSpec, visibility: string, notes: string, remixOf?: string | null, category?: string) => post<GameCard & { previewToken?: string }>('/api/games', { spec, visibility, notes, ...(remixOf ? { remixOf } : {}), ...(category ? { category } : {}) }),
  releaseVersion: (gameId: string, spec: GameSpec, notes: string) => post<GameCard>(`/api/games/${gameId}/versions`, { spec, notes }),
  gameSettings: (gameId: string, body: Record<string, unknown>) => post<GameCard>(`/api/games/${gameId}/settings`, body),
  rate: (gameId: string, stars: number) => post<{ stars: number }>(`/api/games/${gameId}/rating`, { stars }),
  comment: (gameId: string, text: string) => post<{ id: string }>(`/api/games/${gameId}/comments`, { text }),
  deleteComment: (id: string) => post<{ deleted: boolean }>(`/api/comments/${id}/delete`, {}),
  favourite: (gameId: string, on: boolean) => post<{ favourite: boolean }>(`/api/games/${gameId}/favourite`, { on }),
  follow: (handle: string, on: boolean) => post<{ following: boolean }>(`/api/users/${encodeURIComponent(handle)}/follow`, { on }),
  report: (targetType: string, targetId: string, reason: string, details = '') => post<{ id: string }>('/api/reports', { targetType, targetId, reason, details }),
  profile: (handle: string) => request<Record<string, any>>(`/api/users/${encodeURIComponent(handle)}`),
  myProfile: () => request<Record<string, any>>('/api/me/profile'),
  updateProfile: (body: { bio?: string; displayName?: string }) => post<Record<string, unknown>>('/api/me/profile', body),
  deleteAccount: (password: string) => post<{ deleted: boolean }>('/api/me/delete', { password, confirm: 'DELETE' }),
  dashboard: () => request<Record<string, any>>('/api/dashboard'),
  saveDraft: (id: string, title: string, spec: unknown, project: Record<string, unknown> = {}) => post<{ saved: boolean }>(`/api/drafts/${id}`, { title, spec, project }),
  drafts: () => request<{ id: string; title: string; spec: GameSpec; updatedAt: string; project?: Record<string, unknown> }[]>('/api/drafts'),
  createCollection: (title: string) => post<{ id: string; title: string }>('/api/collections', { title }),
  collectionItem: (id: string, gameId: string, on = true) => post<{ ok: boolean }>(`/api/collections/${id}/items`, { gameId, on }),
  adminQueue: () => request<Record<string, any>>('/api/admin/queue'),
  resolveReport: (id: string, action: string, note = '') => post<{ resolved: boolean }>(`/api/admin/reports/${id}/resolve`, { action, note }),
  moderateGame: (id: string, state: 'ok' | 'hidden') => post<Record<string, unknown>>(`/api/admin/games/${id}/moderation`, { state }),
  curate: (id: string, body: { featured?: boolean; editorPick?: boolean }) => post<Record<string, unknown>>(`/api/admin/games/${id}/curate`, body),
  setUserStatus: (id: string, status: 'active' | 'suspended') => post<Record<string, unknown>>(`/api/admin/users/${id}/status`, { status }),
  setRole: (handle: string, role: string) => post<Record<string, unknown>>(`/api/admin/users/${encodeURIComponent(handle)}/role`, { role }),
  products: () => request<{ paymentsMode: string; products: Record<string, any>[] }>('/api/shop/products'),
  createProduct: (body: Record<string, unknown>) => post<{ id: string; split: { creatorCents: number; platformCents: number } }>('/api/shop/products', body),
  purchase: (id: string) => post<Record<string, any>>(`/api/shop/products/${id}/purchase`, {}),
  tip: (handle: string, amountCents: number) => post<Record<string, any>>(`/api/users/${encodeURIComponent(handle)}/tip`, { amountCents }),
  startPlay: (versionId: string, preview?: string | null) => post<{ playId: string | null; tracked: boolean }>('/api/plays', { versionId, ...(preview ? { preview } : {}) }),
  finishPlay: (playId: string, outcome: string, score: number, durationMs: number) => post<{ recorded: boolean }>(`/api/plays/${playId}/finish`, { outcome, score, durationMs }),
  // ---- Optional Solana layer ----
  solanaStatus: () => request<SolanaStatus>('/api/solana/status'),
  walletChallenge: (purpose: 'link' | 'login', address: string) => post<{ nonce: string; message: string; expiresAt: string }>('/api/wallet/challenge', { purpose, address }),
  walletLink: (nonce: string, address: string, signature: string) => post<{ address: string; linked: boolean }>('/api/wallet/link', { nonce, address, signature }),
  walletLogin: (nonce: string, address: string, signature: string) => post<{ user: PublicUser }>('/api/wallet/login', { nonce, address, signature }),
  walletUnlink: () => post<{ linked: boolean }>('/api/wallet/unlink', {}),
  myWallet: () => request<{ wallet: WalletIdentity | null }>('/api/wallet/me'),
  userWallet: (handle: string) => request<{ wallet: WalletIdentity | null }>(`/api/users/${encodeURIComponent(handle)}/wallet`),
  onchain: (gameId: string) => request<{ links: ChainLink[]; provenance: Provenance[] }>(`/api/games/${gameId}/onchain`),
  addChainLink: (gameId: string, kind: 'token' | 'pool', address: string) => post<ChainLink>(`/api/games/${gameId}/chain-links`, { kind, address }),
  provenanceRequest: (versionId: string) => post<{ network: string; signer: string; memo: string; specHash: string; memoProgram: string; note: string }>(`/api/versions/${versionId}/provenance`, {}),
  provenanceConfirm: (versionId: string, signature: string) => post<{ recorded: boolean; explorer?: string }>(`/api/versions/${versionId}/provenance/confirm`, { signature }),
  attest: (scoreId: string) => post<Attestation>(`/api/scores/${scoreId}/attest`, {}),
  anchor: (id: string, signature: string) => post<{ anchored: boolean; explorer?: string }>(`/api/attestations/${id}/anchor`, { signature }),
  blockhash: () => request<{ blockhash: string; lastValidBlockHeight: string }>('/api/solana/blockhash'),
  createIntent: (body: { kind: 'tip'; creator: string; amountCents: number } | { kind: 'product'; productId: string }) => post<PaymentIntent>('/api/payments/intents', body),
  confirmIntent: async (id: string, signature: string) => {
    const r = await fetch(`/api/payments/intents/${id}/confirm`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ signature }) });
    const data = await r.json() as Record<string, any>;
    if (!r.ok) throw new ApiError(r.status, data.code ?? 'UNKNOWN', data.error ?? 'Request failed');
    return data as { status: 'pending' | 'confirmed'; orderId?: string; explorer?: string; message?: string };
  },
  cancelIntent: (id: string) => post<{ status: string }>(`/api/payments/intents/${id}/cancel`, {}),
  register: (email: string, password: string, displayName: string) => post<{ user: PublicUser }>('/api/auth/register', { email, password, displayName }),
  login: (email: string, password: string) => post<{ user: PublicUser }>('/api/auth/login', { email, password }),
  logout: () => post<{ user: null }>('/api/auth/logout', {}),
  catalog: () => request<Catalog>('/api/market/catalog'),
  marketStatus: () => request<Record<string, unknown>>('/api/market/status'),
  resolve: (spec: GameSpec, mode: ModeOptions) => post<Resolution>('/api/market/resolve', { spec, mode }),
  timeline: (spec: GameSpec, end: string, days: number) => post<Timeline>('/api/market/timeline', { spec, end, days }),
  evaluate: (object: unknown, mode: ModeOptions) => post<{ object: MarketObject; reading: Reading }>('/api/market/evaluate', { object, mode }),
  objectReading: (id: string, mode: ModeOptions) => request<{ object: MarketObject; reading: Reading }>(`/api/market/objects/${encodeURIComponent(id)}?${new URLSearchParams(Object.entries(mode).map(([k, v]) => [k, String(v)]))}`),
  createChallenge: (spec: GameSpec, mode: ModeOptions) => post<Challenge>('/api/challenges', { spec, mode }),
  challenge: (id: string) => request<Challenge>(`/api/challenges/${encodeURIComponent(id)}`),
  createGameChallenge: (spec: GameSpec, mode: ModeOptions, play: { difficulty: string; options: Record<string, string> }) => post<Challenge>('/api/challenges', { spec, mode, play }),
  daily: (game: string) => request<Challenge & { day: string }>(`/api/daily/${encodeURIComponent(game)}`),
  submitScore: (id: string, actions: unknown[], clientScore: number, playerName?: string) => post<{ score: number; rank: number | null; verified: boolean }>(`/api/challenges/${encodeURIComponent(id)}/scores`, { actions, clientScore, playerName }),
  leaderboard: (id: string) => request<{ playerName: string; score: number; outcome: string; createdAt: string }[]>(`/api/challenges/${encodeURIComponent(id)}/scores`),
  progress: () => request<{ user: PublicUser | null; games: Record<string, { runs: number; wins: number; best: number }> | null }>('/api/progress'),
};
export type Api = typeof api;
