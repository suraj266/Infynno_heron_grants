/** The cursor of the applications to review, which are sorted by two values and then the id. */
import { PRIORITIES, type ToReviewItem } from '@heron/shared';
import { z } from 'zod';
import { decodeCursor, invalidCursor, type Position } from '../../infrastructure/keyset.js';
import type { ToReviewPosition } from './to-review.repository.js';

const SEPARATOR = ' ';

const valuesSchema = z.tuple([
  z.enum(PRIORITIES),
  z.iso.datetime().transform((text) => new Date(text)),
]);

/** The position of a row in the list, for the cursor of the next page. */
export function positionOf({ priority, receivedAt, id }: ToReviewItem): Position {
  return { value: [priority, receivedAt].join(SEPARATOR), id };
}

/** Where to continue. A cursor from another list gives 422. */
export function readPosition(cursor: string): ToReviewPosition {
  const { value, id } = decodeCursor(cursor);
  const result = valuesSchema.safeParse(String(value).split(SEPARATOR));
  if (!result.success) throw invalidCursor();
  const [priority, receivedAt] = result.data;
  return { priority, receivedAt, id };
}
