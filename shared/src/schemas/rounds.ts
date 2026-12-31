import { z } from 'zod';
import { amountSchema, dateSchema, nameSchema, timeSchema, versionSchema } from './common.js';

/** A funding round, from `GET /api/rounds`. */
export interface Round {
  id: number;
  name: string;
  currency: string;
  budgetMinor: number;
  /** The total of all awards so far, including those already paid. */
  awardedMinor: number;
  /** The closing date and time as the Admin typed them, in the organisation's timezone. */
  closesOn: string;
  closesTime: string;
  /** The same moment in UTC. An application received then or later is late. */
  closesAt: string;
  isClosed: boolean;
  version: number;
}

/** Body of `POST /api/rounds`. */
export const createRoundSchema = z.object({
  name: nameSchema,
  budgetMinor: amountSchema,
  closesOn: dateSchema,
  /** Left out, the organisation's default closing time is used. */
  closesTime: timeSchema.optional(),
});
export type CreateRoundInput = z.infer<typeof createRoundSchema>;

/** Body of `PATCH /api/rounds/{id}`. Only what is sent is changed. */
export const updateRoundSchema = z.object({
  version: versionSchema,
  name: nameSchema.optional(),
  budgetMinor: amountSchema.optional(),
  closesOn: dateSchema.optional(),
  closesTime: timeSchema.optional(),
});
export type UpdateRoundInput = z.infer<typeof updateRoundSchema>;
