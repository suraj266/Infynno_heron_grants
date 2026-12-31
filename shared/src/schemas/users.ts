import { z } from 'zod';
import { ROLES, type Role } from '../enums.js';
import { emailSchema, nameSchema, newPasswordSchema } from './common.js';

/** A user as Admins see them, from `GET /api/users`. */
export interface User {
  id: number;
  name: string;
  email: string;
  role: Role;
  timezone: string;
  /** When they were deactivated, or null while they can sign in. */
  deactivatedAt: string | null;
  createdAt: string;
}

const roleSchema = z.enum(ROLES, 'Choose a role');

/** Body of `POST /api/users`. The Admin chooses the first password and passes it on. */
export const createUserSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  role: roleSchema,
  password: newPasswordSchema,
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

/** Body of `PATCH /api/users/{id}`. Only what is sent is changed. */
export const updateUserSchema = z
  .object({
    name: nameSchema.optional(),
    role: roleSchema.optional(),
    /** False deactivates the user, true lets them sign in again. */
    active: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Send at least one value to change',
  });
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
