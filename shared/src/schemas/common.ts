import { z } from 'zod';
import { MAX_AMOUNT_MINOR } from '../money.js';

/** An IANA timezone such as "Europe/London". Checked against what this computer knows. */
export const timezoneSchema = z.string().refine(isKnownTimezone, 'Choose a timezone from the list');

function isKnownTimezone(value: string): boolean {
  // Offsets such as "+01:00" are accepted by Intl, but don't follow clock changes.
  if (/^[+-]/.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Trimmed and in lower case, so the same person can't sign up twice by changing capitals. */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Use at most 254 characters')
  .pipe(z.email('Enter a valid email address'));

/** Long passwords matter more than special characters. The upper limit stops very slow hashing. */
export const newPasswordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(200, 'Use at most 200 characters');

/** The id of a record, as a number in JSON. */
export const idSchema = z.number().int().positive();

/** A user, applicant or other record that something refers to, with the name to show for it. */
export interface NamedRecord {
  id: number;
  name: string;
}

/**
 * The version of the record that the client loaded. If someone has changed the record since, the
 * API answers 409 with `stale_version` instead of overwriting that change.
 */
export const versionSchema = z.number().int().positive();

/**
 * One line of text that people type, trimmed. It refuses characters that nobody can see, such as
 * NUL, and half of a two-part character, which is left when a client cuts a text inside an emoji.
 * MySQL can't store that half in the history.
 */
export const textLineSchema = z
  .string()
  .trim()
  .refine(
    (text) => text.isWellFormed() && !/\p{Cc}/u.test(text),
    "Remove the characters that can't be shown",
  );

/** Text of one or more lines, trimmed. It refuses the same characters as `textLineSchema`. */
export function textBlockSchema({
  maxLength,
  emptyMessage,
}: {
  maxLength: number;
  emptyMessage: string;
}) {
  return z
    .string()
    .transform((text) => text.replaceAll('\r\n', '\n').trim())
    .pipe(
      z
        .string()
        .min(1, emptyMessage)
        .max(maxLength, `Use at most ${maxLength} characters`)
        .refine(
          (text) => text.isWellFormed() && !/[^\P{Cc}\n]/u.test(text),
          "Remove the characters that can't be shown",
        ),
    );
}

/** Why someone decided something, in one or more lines. It is shown to other people. */
export const reasonSchema = textBlockSchema({ maxLength: 1000, emptyMessage: 'Enter a reason' });

/** A name that people give to something: trimmed and not empty. */
export const nameSchema = textLineSchema
  .min(1, 'Enter a name')
  .max(200, 'Use at most 200 characters');

/** An amount above zero, in minor units. */
export const amountSchema = z
  .number('Enter an amount, such as 24,000')
  .int('Use at most two decimal places')
  .min(1, 'Enter an amount above 0')
  .max(MAX_AMOUNT_MINOR, 'This amount is too large');

/**
 * The years a date can have. Anything else is a typing mistake, and the first and last years that
 * exist would leave what MySQL can store once they are converted to UTC.
 */
export const EARLIEST_YEAR = 2000;
export const LATEST_YEAR = 2100;

/** A day without a time, such as "2027-01-31". */
export const dateSchema = z.iso
  .date({ error: 'Enter a date', abort: true })
  .refine(
    (date) => date >= `${EARLIEST_YEAR}-01-01` && date <= `${LATEST_YEAR}-12-31`,
    `Enter a date between the years ${EARLIEST_YEAR} and ${LATEST_YEAR}`,
  );

/** A time on a 24-hour clock, such as "17:00". */
export const timeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a time, such as 17:00');

/** What a list needs to continue where the previous page ended. From a web address, so text. */
export const pagingSchema = z.object({
  // It can hold a name of 200 characters, which takes far more than 200 in some scripts.
  cursor: z.string().max(2000).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type PagingInput = z.infer<typeof pagingSchema>;
