/** The cursor of the application list, whose value depends on what the list is sorted by. */
import type { ApplicationListItem, ApplicationSort } from '@heron/shared';
import { z } from 'zod';
import { decodeCursor, invalidCursor, type Position } from '../../infrastructure/keyset.js';
import type { ListRange } from './application-list.repository.js';

const momentSchema = z.iso.datetime().transform((text) => new Date(text));

/** Turns the value in a cursor back into the one that the list is sorted by. */
const VALUE_SCHEMAS: Readonly<Record<ApplicationSort, z.ZodType<Date | number | null>>> = {
  received: momentSchema,
  updated: momentSchema,
  score: z
    .string()
    .regex(/^\d{1,2}\.\d{2}$/)
    .transform(Number)
    .nullable(),
  amount: z.number().int().nullable(),
};

/** The position of a row in the list, for the cursor of the next page. */
export function positionOf(item: ApplicationListItem, sort: ApplicationSort): Position {
  const values: Record<ApplicationSort, Position['value']> = {
    received: item.receivedAt,
    updated: item.updatedAt,
    score: item.finalScore,
    amount: item.amountRequestedMinor,
  };
  return { value: values[sort], id: item.id };
}

/** Where to continue. A cursor from a list with another sort order gives 422. */
export function readPosition(cursor: string, sort: ApplicationSort): ListRange['after'] {
  return readWith(VALUE_SCHEMAS[sort], cursor);
}

/** The same for the list of changes, which is always sorted by the last change. */
export function readChangePosition(cursor: string): { value: Date; id: number } {
  return readWith(momentSchema, cursor);
}

function readWith<Value>(schema: z.ZodType<Value>, cursor: string): { value: Value; id: number } {
  const { value, id } = decodeCursor(cursor);
  const result = schema.safeParse(value);
  if (!result.success) throw invalidCursor();
  return { value: result.data, id };
}
