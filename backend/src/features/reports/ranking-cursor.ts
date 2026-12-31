/** The cursor of a ranking, which carries the ranks on to the next page. */
import { z } from 'zod';
import { decodeCursor, invalidCursor, type Position } from '../../infrastructure/keyset.js';
import type { RankingPosition } from './ranks.js';

const SEPARATOR = ' ';

const countSchema = z.coerce.number().int().positive();
const valuesSchema = z.tuple([z.string().regex(/^\d{1,2}\.\d{2}$/), countSchema, countSchema]);

/** Packs a position for the cursor of the next page. */
export function toCursorPosition({ id, score, rank, place }: RankingPosition): Position {
  return { value: [score, rank, place].join(SEPARATOR), id };
}

/** Where to continue. A cursor from another list gives 422. */
export function readPosition(cursor: string): RankingPosition {
  const { value, id } = decodeCursor(cursor);
  const result = valuesSchema.safeParse(String(value).split(SEPARATOR));
  if (!result.success) throw invalidCursor();
  const [score, rank, place] = result.data;
  return { id, score, rank, place };
}
