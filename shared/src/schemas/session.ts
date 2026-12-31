import { z } from 'zod';
import type { Role } from '../enums.js';
import type { Permission } from '../permissions.js';
import { emailSchema } from './common.js';

/** Body of `POST /api/session`. */
export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password').max(200, 'Use at most 200 characters'),
});
export type SignInInput = z.infer<typeof signInSchema>;

/** The signed-in user, as returned by `GET /api/session` and `POST /api/session`. */
export interface CurrentUser {
  id: number;
  name: string;
  email: string;
  role: Role;
  /** Decides which buttons and pages are shown. The API checks every request again. */
  permissions: readonly Permission[];
  timezone: string;
  organisation: {
    id: number;
    name: string;
    timezone: string;
    currency: string;
  };
}
