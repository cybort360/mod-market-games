/** Deterministic LCG. Same seed → same sequence on every platform. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
export const clamp = (x: number, a: number, b: number): number => Math.max(a, Math.min(b, x));
