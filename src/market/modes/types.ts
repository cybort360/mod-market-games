import type { Mode } from '../sdk/catalog.ts';
import type { Datum } from '../sdk/evaluate.ts';
import type { SourceRef } from '../sdk/schema.ts';

export interface FetchOptions {
  /** Max acceptable cache age for this request. */
  ttlMs: number;
  /** How old a last-good response may be if the provider fails (0 = never). */
  lastGoodMs: number;
}

/** One implementation per data mode. Implementations throw AppError on failure; they never substitute other data. */
export interface DataProvider {
  readonly mode: Mode;
  fetch(ref: SourceRef, opts: FetchOptions): Promise<Datum>;
}
