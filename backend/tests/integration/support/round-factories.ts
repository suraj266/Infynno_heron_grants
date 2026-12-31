import { insertRound, type StoredRound } from '../../../src/features/rounds/rounds.repository.js';
import type { Database } from '../../../src/infrastructure/database.js';
import { toInstant } from '../../../src/infrastructure/local-time.js';

type ChosenValues = Pick<
  StoredRound,
  'name' | 'budgetMinor' | 'currency' | 'closesOn' | 'closesTime'
>;

/**
 * Adds a round to an organisation made by `createTestOrganisation`, so in London. It is in pounds
 * and open for years unless the test chooses another closing time, which can be in the past.
 */
export async function createTestRound(
  db: Database,
  organisationId: number,
  chosen: Partial<ChosenValues> = {},
): Promise<StoredRound> {
  const values: ChosenValues = {
    name: 'Test round',
    budgetMinor: 10_000_000,
    currency: 'GBP',
    closesOn: '2099-01-31',
    closesTime: '17:00',
    ...chosen,
  };
  const round = {
    ...values,
    closesAt: toInstant(values.closesOn, values.closesTime, 'Europe/London'),
  };
  const id = await insertRound(db, organisationId, round);
  return { ...round, id, awardedMinor: 0, version: 1 };
}
