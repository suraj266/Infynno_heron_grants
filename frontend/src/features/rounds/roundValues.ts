import { parseAmount } from '@heron/shared';

/** What is typed in the fields of a round, named after the values in the request body. */
export type RoundValues = Record<'name' | 'budgetMinor' | 'closesOn' | 'closesTime', string>;

/**
 * The request body for what was typed.
 *
 * A budget that isn't an amount becomes null, which the schema refuses. As undefined it would mean
 * "leave the budget as it is", and the round would seem to be saved with what was typed.
 */
export function toRoundBody({ budgetMinor, ...values }: RoundValues) {
  return { ...values, budgetMinor: parseAmount(budgetMinor) ?? null };
}
