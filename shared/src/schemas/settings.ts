import { z } from 'zod';
import { CURRENCIES } from '../enums.js';
import { timeSchema, timezoneSchema, versionSchema } from './common.js';

/** An organisation's settings, from `GET /api/settings`. */
export interface OrganisationSettings {
  name: string;
  /** Closing times and reports use it. */
  timezone: string;
  /** The currency of new rounds. Existing rounds keep theirs. */
  currency: string;
  /** Filled in for a new round without a closing time, such as "17:00". */
  defaultClosingTime: string;
  version: number;
}

/** Body of `PATCH /api/settings`. Only what is sent is changed. */
export const updateSettingsSchema = z.object({
  version: versionSchema,
  timezone: timezoneSchema.optional(),
  currency: z.enum(CURRENCIES, 'Choose a currency from the list').optional(),
  defaultClosingTime: timeSchema.optional(),
});
export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;
