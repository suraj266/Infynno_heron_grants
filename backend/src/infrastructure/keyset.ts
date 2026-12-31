/**
 * Paging by position (docs/decisions/016-lists-and-paging.md). A cursor holds the sort value and
 * id of the last row that was sent, and the next page starts after it.
 */
import type { Expression, ExpressionBuilder, ReferenceExpression, SqlBool } from 'kysely';
import type { Page } from '@heron/shared';
import { z } from 'zod';
import { invalidFields, type AppError } from '../errors.js';

export type SortDirection = 'asc' | 'desc';

/** Where a page ended. The id decides between rows with the same sort value. */
export interface Position {
  value: string | number | null;
  id: number;
}

const positionSchema = z.object({
  value: z.union([z.string(), z.number(), z.null()]),
  id: z.number().int().positive(),
});

/** Packs a position into text for a web address. Clients must not rely on what is inside. */
export function encodeCursor({ value, id }: Position): string {
  return Buffer.from(JSON.stringify({ value, id })).toString('base64url');
}

/** Unpacks a cursor. One that isn't ours is the client's mistake, and gives 422. */
export function decodeCursor(cursor: string): Position {
  try {
    return positionSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')));
  } catch {
    throw invalidCursor();
  }
}

/** For a cursor that can't be used, such as one from a list with another sort order. */
export function invalidCursor(): AppError {
  return invalidFields({ cursor: 'This page of the list no longer exists. Start again' });
}

/**
 * The condition for rows after a position, in a list sorted by `column` and then `id`. It is
 * written with OR, because MySQL reads that from the index, and `(column, id) > (?, ?)` not.
 */
export function isAfter<DB, TB extends keyof DB>(
  eb: ExpressionBuilder<DB, TB>,
  { column, id }: { column: ReferenceExpression<DB, TB>; id: ReferenceExpression<DB, TB> },
  position: { value: string | number | Date; id: number },
  direction: SortDirection,
): Expression<SqlBool> {
  const operator = direction === 'asc' ? '>' : '<';
  return eb.or([
    eb(column, operator, position.value as never),
    eb.and([eb(column, '=', position.value as never), eb(id, operator, position.id as never)]),
  ]);
}

/**
 * Splits rows into a page and the cursor of the next one. Load one row more than the page needs:
 * that extra row is how we know there is a next page, without counting.
 */
export function toPage<Item>(
  rows: readonly Item[],
  limit: number,
  positionOf: (item: Item) => Position,
): Page<Item> {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  const hasMore = rows.length > limit && last !== undefined;
  return { items, nextCursor: hasMore ? encodeCursor(positionOf(last)) : null };
}
