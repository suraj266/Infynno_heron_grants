/** Optimizer hints: comments in a query that tell MySQL how to run it. */
import { sql, type RawBuilder } from 'kysely';

/**
 * For a query that reads an index in its order and stops as soon as the page is full.
 *
 * If MySQL believes that a joined table is tiny, it likes to join through a hash table. That loses
 * the order of the index, so it reads and sorts every match first, which took 13 seconds with a
 * million entries of history. It believes this for a while after the first rows were added, because
 * it counts the rows of a table only now and then. `NO_BNL()` rules out such joins.
 */
export function readInOrder(...otherHints: string[]): RawBuilder<unknown> {
  // MySQL reads only the first comment with hints, so all of them have to be in one.
  return sql`/*+ ${sql.raw(['NO_BNL()', ...otherHints].join(' '))} */`;
}
