import { z } from 'zod';
import { newPasswordSchema, timezoneSchema } from './common.js';

/** Body of `PATCH /api/me`: users can change their own timezone, password, or both. */
export const updateProfileSchema = z
  .object({
    timezone: timezoneSchema.optional(),
    password: z
      .object({
        /** Asked for again, so that an unattended computer isn't enough to take over an account. */
        current: z.string().min(1, 'Enter your current password').max(200),
        next: newPasswordSchema,
      })
      .optional(),
  })
  .refine((body) => body.timezone !== undefined || body.password !== undefined, {
    message: 'Send a timezone, a password, or both',
  });
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
