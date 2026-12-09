// The shared rules runtime contract. Every MOD game is a pure, deterministic state machine:
//   init(params, seed, difficulty, options) → state
//   step(state, action) → state            (no clocks, no DOM, no network; RNG lives in state)
// Market data reaches a game only as numeric parameters: fixed at session start, or — in a
// historical replay — one deterministic parameter set per period from a timeline locked at start.

export interface ParameterDefinition {
  id: string;
  label: string;
  description: string;
  /** What kind of market signal is intended to drive it (documentation for creators). */
  marketRole: string;
  min: number;
  max: number;
  /** Required parameters must be bound to market data. Optional ones fall back to `neutral`. */
  required: boolean;
  /** Neutral design value used when an optional parameter is unbound (not market data). */
  neutral: number;
}

export interface DifficultyDefinition { id: string; label: string; description: string }
export interface OptionDefinition { id: string; label: string; choices: readonly { id: string; label: string; description: string }[]; default: string }

export type GameParams = Readonly<Record<string, number>>;

/** One market day of a historical replay: the completed game parameters resolved as of `date`. */
export interface MarketDay { date: string; params: GameParams }

/**
 * Parameters for period `index` (a City month, a Wars turn, a Volatility course segment).
 * Without a timeline the session's fixed parameters apply; with one, days advance and loop.
 */
export function paramsForPeriod(base: GameParams, timeline: readonly MarketDay[] | undefined, index: number): GameParams {
  if (!timeline?.length) return base;
  return timeline[((index % timeline.length) + timeline.length) % timeline.length]!.params;
}
export const dayForPeriod = (timeline: readonly MarketDay[] | undefined, index: number): string | null =>
  timeline?.length ? timeline[((index % timeline.length) + timeline.length) % timeline.length]!.date : null;
export const MAX_TIMELINE_DAYS = 365;

export interface InitContext {
  params: GameParams;
  seed: number;
  difficulty: string;
  options: Readonly<Record<string, string>>;
  /** Compiled creator rules (graph, variables, objectives, scene). */
  mod?: import('../graph/compile.ts').CompiledMod;
  /** Historical replay: one parameter set per market day; periods advance through it (looping). */
  timeline?: readonly MarketDay[];
}

export type GameStatus = { phase: 'playing' } | { phase: 'won'; reason: string } | { phase: 'lost'; reason: string };

export interface Objective { id: string; label: string; progress: number; done: boolean; kind: 'victory' | 'milestone' | 'failure-guard' }
export interface ScoreLine { label: string; value: number }
export interface ScoreSummary { total: number; lines: ScoreLine[] }
export interface TutorialStep { title: string; body: string }
export interface LogEntry { turn: number; kind: 'info' | 'good' | 'bad' | 'event'; text: string }

export interface GameDefinition<State, Action> {
  readonly id: string;
  readonly title: string;
  /** Bump whenever rules change in a way that alters outcomes; recorded with every session and score. */
  readonly rulesVersion: number;
  readonly parameters: readonly ParameterDefinition[];
  readonly difficulties: readonly DifficultyDefinition[];
  readonly options: readonly OptionDefinition[];
  readonly tutorial: readonly TutorialStep[];
  /** Upper bound on actions in one session; replays beyond it are rejected. */
  readonly maxActions: number;
  /** Signals, actions, resources, environment targets and events available to creator rules graphs. */
  readonly hooks: import('../graph/catalog.ts').GameHooks;
  init(ctx: InitContext): State;
  /** Returns a reason string if the action is not legal in this state. */
  validate(state: State, action: Action): string | null;
  /** Pure transition. Illegal actions must be rejected by `validate` first. */
  step(state: State, action: Action): State;
  status(state: State): GameStatus;
  objectives(state: State): Objective[];
  score(state: State): ScoreSummary;
  /** Structural check of untrusted actions (e.g. from a submitted replay). */
  parseAction(raw: unknown): Action | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyGame = GameDefinition<any, any>;
