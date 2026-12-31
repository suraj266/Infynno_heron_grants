import type { z } from 'zod';
import { AppError } from '../errors.js';

/**
 * Checks what a client sent and returns it with its proper type. If it is invalid, this throws a
 * `ZodError`, which the error handler turns into 422 with a message for each field.
 */
export function parseInput<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
): z.output<Schema> {
  // Without a body, Express gives undefined. An empty object then names each missing field.
  return schema.parse(value ?? {}, {
    error: ({ input }) => (input === undefined ? 'This value is required' : undefined),
  });
}

/**
 * Reads a record's id from the address, such as `req.params.id`. Anything but a whole number can't
 * be the id of a record, so the answer is the same as for one that doesn't exist.
 */
export function parseId(text: string | string[] | undefined): number {
  if (typeof text !== 'string' || !/^[1-9]\d{0,14}$/.test(text)) {
    throw new AppError('not_found', 'not_found', 'There is nothing at this address');
  }
  return Number(text);
}
