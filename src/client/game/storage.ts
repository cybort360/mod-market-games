import type { SessionRecord } from '../../game/runtime/session.ts';

// Local persistence: saves (resume), progression and accessibility preferences. Signed-in players
// additionally get server-side progression computed from their verified challenge scores.

const get = <T>(k: string, fallback: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; } };
const set = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage full or disabled */ } };

export interface SaveSlot { session: SessionRecord; savedAt: string; label: string }
export const saves = {
  load: (key: string) => get<SaveSlot | null>(`mod.save.${key}`, null),
  store: (key: string, session: SessionRecord, label: string) => set(`mod.save.${key}`, { session, savedAt: new Date().toISOString(), label }),
  clear: (key: string) => { try { localStorage.removeItem(`mod.save.${key}`); } catch { /* ignore */ } },
};

export interface GameProgress { plays: number; wins: number; best: number; tutorialSeen: boolean; wonOn: string[] }
const PKEY = 'mod.progress.v1';
export const progress = {
  all: () => get<Record<string, GameProgress>>(PKEY, {}),
  of: (game: string): GameProgress => ({ plays: 0, wins: 0, best: 0, tutorialSeen: false, wonOn: [], ...progress.all()[game] }),
  update(game: string, fn: (p: GameProgress) => GameProgress) { const all = progress.all(); all[game] = fn(progress.of(game)); set(PKEY, all); },
  /** Hard unlocks after a win on normal (or hard). */
  unlocked: (game: string, difficulty: string) => difficulty !== 'hard' || progress.of(game).wonOn.some((d) => d === 'normal' || d === 'hard'),
};

export interface A11y { reducedMotion: boolean; highContrast: boolean }
export const a11y = {
  get: (): A11y => get('mod.a11y', { reducedMotion: typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches, highContrast: false }),
  set: (v: A11y) => set('mod.a11y', v),
};
