import { z } from 'zod';

/** The person chosen in a `PersonField`, which is empty until someone is. */
export const personIdSchema = z.coerce.number().int().positive('Choose a person');
