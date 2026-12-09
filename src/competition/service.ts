import { randomUUID } from 'node:crypto';
import * as z from 'zod';
import { AppError } from '../platform/errors.ts';
import type { PublicUser } from '../auth/service.ts';
import type { Repository } from '../persistence/types.ts';
import type { CaptureService, CaptureView } from '../market/captures.ts';
import { gameRegistry, GAME_IDS, type GameId } from '../game/registry.ts';
import { completeParams, replay, type SessionRecord } from '../game/runtime/session.ts';
import { hashSeed } from '../game/runtime/rng.ts';
import { templates } from '../spec/templates.ts';
import { compileSpecMod } from '../spec/mod.ts';
import type { ModeOptions } from '../market/sdk/schema.ts';

export const scoreInput = z.object({
  actions: z.array(z.unknown()).max(20_000),
  playerName: z.string().trim().min(1).max(40).optional(),
  clientScore: z.number().int().optional(),
});

/** The authoritative session for a challenge: params, seed and play settings come from the immutable capture. */
export function challengeSession(c: CaptureView, actions: unknown[]): SessionRecord {
  const def = gameRegistry[c.spec.game];
  const p = completeParams(def, c.params);
  if (!p.params) throw new AppError('DATA_UNAVAILABLE', `Challenge is missing required inputs: ${p.missing.join(', ')}`);
  const mod = compileSpecMod(c.spec);
  return { game: def.id, rulesVersion: def.rulesVersion, params: p.params, seed: c.seed, difficulty: c.play.difficulty, options: c.play.options, actions, ...(mod ? { mod } : {}) };
}

/**
 * Competition: server-validated scores, leaderboards, daily challenges and progression.
 * A score is accepted only if the server re-executes the submitted inputs from the challenge's
 * locked seed and parameters, the run has ended, and the result equals the claimed score.
 */
export function createCompetitionService(repo: Repository, captures: CaptureService, o: { liveAvailable: boolean; now?: () => number }) {
  const now = o.now ?? Date.now;
  return {
    async submit(challengeId: string, body: unknown, user: PublicUser | null) {
      const parsed = scoreInput.safeParse(body);
      if (!parsed.success) throw new AppError('VALIDATION_FAILED', 'Body must be {actions[], playerName?, clientScore?}', { details: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) });
      const c = await captures.get(challengeId);
      const def = gameRegistry[c.spec.game];
      // Version integrity: a challenge is replayed only under the rules it was locked with.
      if (c.play.rulesVersion !== undefined && c.play.rulesVersion !== def.rulesVersion)
        throw new AppError('CONFLICT', `This challenge was locked under ${def.title} rules v${c.play.rulesVersion}; the server now runs v${def.rulesVersion}. Scores can no longer be verified for it.`);
      const result = replay(def, challengeSession(c, parsed.data.actions));
      if (!result.ok) throw new AppError('VALIDATION_FAILED', `Replay rejected: ${result.error}`);
      if (result.status!.phase === 'playing') throw new AppError('VALIDATION_FAILED', 'Replay rejected: the run has not finished');
      const score = result.score!;
      if (parsed.data.clientScore !== undefined && parsed.data.clientScore !== score.total)
        throw new AppError('CONFLICT', `Replay mismatch: client reported ${parsed.data.clientScore}, server computed ${score.total}`);
      const status = result.status as { phase: 'won' | 'lost'; reason: string };
      const record = await repo.scores.create({
        id: randomUUID(), createdAt: new Date(now()).toISOString(), challengeId: c.id, game: def.id, rulesVersion: def.rulesVersion,
        score: score.total, outcome: status.phase, reason: status.reason, summary: score.lines, actions: parsed.data.actions,
        userId: user?.id ?? null, playerName: user?.displayName ?? parsed.data.playerName ?? 'Anonymous',
      });
      const board = await repo.scores.top(c.id, 100);
      const rank = board.findIndex((s) => s.id === record.id) + 1 || null;
      const { actions: _a, ...view } = record;
      return { ...view, rank, verified: true };
    },
    leaderboard: (challengeId: string, limit = 20) => repo.scores.top(challengeId, Math.min(100, Math.max(1, limit))),
    /** Today's challenge for a game (UTC day). Created on first request; identical for everyone. */
    async daily(game: GameId): Promise<CaptureView & { day: string }> {
      const day = new Date(now()).toISOString().slice(0, 10);
      const existing = await repo.daily.get(day, game);
      if (existing) return { ...(await captures.get(existing)), day };
      const spec = templates.find((t) => t.game === game)!;
      const daySeed = hashSeed('daily', day, game);
      // Live data when the server has a CoinGecko key; otherwise an explicitly labelled sandbox day.
      // If live data is configured but unavailable, the request fails — no silent synthetic fallback.
      const mode: ModeOptions = o.liveAvailable ? { mode: 'live' } : { mode: 'sandbox', scenario: (['normal', 'storm', 'quiet'] as const)[daySeed % 3]!, seed: daySeed % 100_000 };
      const options: Record<string, string> = game === 'wars' ? { faction: (['builders', 'yield', 'memes', 'vaults'] as const)[daySeed % 4]! } : game === 'arcade' ? { course: 'sprint', assist: 'off' } : {};
      const created = await captures.create(spec, mode, { difficulty: 'normal', options });
      const id = await repo.daily.claim(day, game, created.id);
      return { ...(await captures.get(id)), day };
    },
    async progress(user: PublicUser) {
      const rows = await repo.scores.byUser(user.id);
      return Object.fromEntries(GAME_IDS.map((g) => {
        const mine = rows.filter((r) => r.game === g);
        return [g, { runs: mine.length, wins: mine.filter((r) => r.outcome === 'won').length, best: mine.reduce((a, r) => Math.max(a, r.score), 0) }];
      }));
    },
  };
}
export type CompetitionService = ReturnType<typeof createCompetitionService>;
