import { parseAmount } from '@heron/shared';
import type { z } from 'zod';
import { localDateAndTime } from '../../lib/dates';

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

/** When a round closes, by the organisation's clock. */
type Closing = Partial<Pick<RoundValues, 'closesOn' | 'closesTime'>>;

/**
 * A round's schema that also refuses a closing time in the past, so that nobody has to wait for the
 * API to say so. The API has the last word: its clock counts, not the one of this computer.
 *
 * `saved` is what the round has now. Leaving that as it is stays possible after the round has
 * closed, because its name or budget may still have to change.
 */
export function withFutureClosing<Body extends Closing>(
  schema: z.ZodType<Body>,
  timezone: string,
  saved?: Required<Closing>,
): z.ZodType<Body> {
  return schema.refine(
    ({ closesOn = '', closesTime = '' }) => {
      if (closesOn === saved?.closesOn && closesTime === saved.closesTime) return true;
      const now = localDateAndTime(new Date(), timezone);
      // Written like this, a later moment is also the greater text.
      return !now || `${closesOn} ${closesTime}` > `${now.date} ${now.time}`;
    },
    { path: ['closesOn'], message: 'Choose a closing date and time in the future' },
  );
}
