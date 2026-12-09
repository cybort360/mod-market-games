import type { AnyGame } from '../../game/runtime/types.ts';
import { replay, type SessionRecord } from '../../game/runtime/session.ts';

/**
 * Client-side session controller. Holds the authoritative local state, records every accepted
 * action (the replay log), and notifies renderers. Renderers never mutate state directly.
 */
export interface Controller {
  readonly def: AnyGame;
  readonly state: unknown;
  readonly session: SessionRecord;
  dispatch(action: unknown): string | null;
  restart(seed?: number): void;
  subscribe(fn: () => void): () => void;
}

export function createController(def: AnyGame, base: Omit<SessionRecord, 'actions'>, actions: unknown[] = []): Controller {
  let session: SessionRecord = { ...base, actions: [] };
  let state: unknown;
  const listeners = new Set<() => void>();
  const emit = () => { for (const l of listeners) l(); };
  const load = (acts: unknown[]) => {
    const r = replay(def, { ...session, actions: acts });
    if (r.ok) { state = r.state; session = { ...session, actions: [...acts] }; }
    else { state = replay(def, { ...session, actions: [] }).state; session = { ...session, actions: [] }; }
  };
  load(actions);
  return {
    def,
    get state() { return state; },
    get session() { return session; },
    dispatch(action) {
      const why = def.validate(state, action);
      if (why) return why;
      state = def.step(state, action);
      const acts = session.actions;
      const last = acts.at(-1) as { type?: string; dir?: number; n?: number } | undefined;
      const a = action as { type?: string; dir?: number; n?: number };
      // Volatility logs per-tick inputs as run-length segments (identical replay, far smaller log).
      if (a.type === 'run' && last?.type === 'run' && last.dir === a.dir && (last.n ?? 0) + (a.n ?? 0) <= 600) acts[acts.length - 1] = { ...last, n: (last.n ?? 0) + (a.n ?? 0) };
      else acts.push(action);
      emit();
      return null;
    },
    restart(seed) { session = { ...session, seed: seed ?? session.seed, actions: [] }; load([]); emit(); },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
