// Marketplace revenue splits (proposed policy). Integer cents; the creator share is rounded down,
// the platform receives the remainder, so creator + platform always equals the amount.
export const SPLITS = { paid_game: 0.85, premium_template: 0.85, cosmetic: 0.85, tip: 0.95 } as const;
export type SaleKind = keyof typeof SPLITS;

export function split(kind: SaleKind, amountCents: number): { creatorCents: number; platformCents: number } {
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new Error('amount must be a positive integer number of cents');
  const creatorCents = Math.floor(amountCents * SPLITS[kind] + 1e-9);
  return { creatorCents, platformCents: amountCents - creatorCents };
}

/**
 * Payments policy. `disabled` (default, and the only mode allowed in production) blocks all sales.
 * `test` records simulated orders for demonstrations: no payment processor, no wallet, no chain,
 * no money moves. There is no native token, land sale, chance-based reward or wagering anywhere.
 */
export type PaymentsMode = 'disabled' | 'test' | 'devnet';
