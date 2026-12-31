/**
 * What partners send and get (docs/05-api-design.md). The same schemas check their requests, give
 * the answers their types and make the OpenAPI description, so these three can't differ. They can
 * only change in ways that don't break partners.
 */
import {
  APPLICATION_STATES,
  pagingSchema,
  PROGRAMMES,
  recordPaymentSchema,
  textLineSchema,
} from '@heron/shared';
import { z } from 'zod';

const ROUND_ID = { description: 'The round it belongs to, from `GET /rounds`.', examples: [7] };
const STATE_DESCRIPTION =
  'How far it is: `submitted`, `eligibility`, `in_review`, `scored`, then `awarded` or `declined`. An awarded application becomes `disbursed` once it is paid.';

/** An amount of money, always with its currency. */
export const amountSchema = z
  .object({
    minor: z
      .int()
      .nonnegative()
      .meta({ description: 'In the smallest unit of the currency, such as pence.' }),
    currency: z.string().length(3).meta({ description: 'A code from ISO 4217.' }),
  })
  .meta({
    description: 'An amount of money.',
    examples: [{ minor: 2_400_000, currency: 'GBP' }],
  });

/** An application as partners see it. Never add people's names, reviews or bank accounts. */
export const applicationSchema = z
  .object({
    id: z
      .int()
      .positive()
      .meta({ examples: [1042] }),
    external_reference: z
      .string()
      .nullable()
      .meta({
        description: 'What the partner that sent it calls it. `null` if it had none.',
        examples: ['PORTAL-88'],
      }),
    round_id: z.int().positive().meta(ROUND_ID),
    state: z.enum(APPLICATION_STATES).meta({ description: STATE_DESCRIPTION }),
    late: z.boolean().meta({ description: 'Whether it arrived after its round had closed.' }),
    received_at: z.iso.datetime(),
    updated_at: z.iso
      .datetime()
      .meta({ description: 'The last change. Lists are in this order, the oldest first.' }),
    applicant_name: z
      .string()
      .nullable()
      .meta({
        description: 'The organisation or group that applies. `null` until its PDF has been read.',
        examples: ['Lantern Reading Project'],
      }),
    project_title: z
      .string()
      .nullable()
      .meta({ examples: ['Reading buddies for primary schools'] }),
    programme: z.enum(PROGRAMMES).nullable(),
    amount_requested: amountSchema.nullable(),
    final_score: z
      .string()
      .regex(/^\d{1,2}\.\d{2}$/)
      .nullable()
      .meta({
        description:
          'From 0 to 10. Text, so that `7.50` keeps its two decimals. `null` until all reviews are in.',
        examples: ['7.50'],
      }),
    awarded_amount: amountSchema.nullable(),
  })
  .meta({ description: 'A grant application.' });
export type PublicApplication = z.infer<typeof applicationSchema>;

/** Answer of `GET /api/v1/applications`. */
export const applicationListSchema = z
  .object({
    data: z.array(applicationSchema),
    next_cursor: z.string().nullable().meta({
      description: 'Send it as `cursor` to get the next page. `null` on the last page.',
    }),
  })
  .meta({ description: 'One page of applications.' });
export type PublicApplicationList = z.infer<typeof applicationListSchema>;

/** A funding round as partners see it. */
export const roundSchema = z
  .object({
    id: z
      .int()
      .positive()
      .meta({ examples: [7] }),
    name: z.string().meta({ examples: ['Spring 2027'] }),
    currency: z
      .string()
      .length(3)
      .meta({
        description: 'Of all amounts in this round. A code from ISO 4217.',
        examples: ['GBP'],
      }),
    closes_at: z.iso
      .datetime()
      .meta({ description: 'An application that arrives at this moment or later is late.' }),
    closed: z
      .boolean()
      .meta({ description: 'A closed round still takes applications, but they are late.' }),
  })
  .meta({ description: 'A funding round.' });

/** Answer of `GET /api/v1/rounds`. */
export const roundListSchema = z
  .object({ data: z.array(roundSchema) })
  .meta({ description: 'Every round, the one that closes last first.' });
export type PublicRoundList = z.infer<typeof roundListSchema>;

/** The body of every error, which both APIs share. */
export const errorSchema = z
  .object({
    error: z.object({
      code: z.string().meta({
        description: 'Meant for code: it never changes.',
        examples: ['validation_failed'],
      }),
      message: z.string().meta({
        description: 'Can be shown to a person.',
        examples: ['Some values are not valid'],
      }),
      details: z
        .record(z.string(), z.unknown())
        .optional()
        .meta({
          description:
            'More facts. With `validation_failed`, `fields` has a message for each value.',
          examples: [{ fields: { round_id: 'Choose a round from the list' } }],
        }),
      request_id: z.string().meta({ description: 'Quote it when you ask us about this request.' }),
    }),
  })
  .meta({ description: 'Why a request was refused.' });

/**
 * Refuses names that we don't know. Ignoring a typing mistake in a filter would return everything,
 * and in `external_reference` it would make a repeated upload a second application.
 */
function refuseUnknown(what: string) {
  return ({ code }: { code?: string }) =>
    code === 'unrecognized_keys' ? `There is no ${what} with this name` : undefined;
}

const roundIdSchema = z.coerce.number<string>('Use the id of a round').int().positive();

/** What MySQL can compare a time with, and more than any partner needs. */
const EARLIEST_CHANGE = '1970-01-01T00:00:00.000Z';
const LATEST_CHANGE = '9999-12-31T00:00:00.000Z';

const changedSinceSchema = z.iso
  .datetime({ offset: true, error: 'Use a time with an offset, such as 2026-12-30T09:00:00Z' })
  .meta({ examples: ['2026-12-30T09:00:00Z'] })
  .transform((text) => new Date(text))
  .refine(
    (moment) => moment >= new Date(EARLIEST_CHANGE) && moment <= new Date(LATEST_CHANGE),
    'Use a time from 1970 or later',
  );

/** What is behind the "?" of `GET /api/v1/applications`. */
export const listApplicationsSchema = z.strictObject(
  {
    round_id: roundIdSchema.optional().meta({
      description: 'Only applications of this round.',
      examples: [7],
    }),
    state: z
      .enum(APPLICATION_STATES, `Use one of: ${APPLICATION_STATES.join(', ')}`)
      .optional()
      .meta({ description: 'Only applications in this state now.' }),
    changed_since: changedSinceSchema.optional().meta({
      description:
        'Only applications that changed at this time or later. In a web address, the `+` of an offset has to be written as `%2B`.',
    }),
    limit: pagingSchema.shape.limit.meta({ description: 'How many to return.' }),
    cursor: pagingSchema.shape.cursor.meta({
      description:
        'The `next_cursor` of the page before. Keep the filters the same from page to page.',
    }),
  },
  { error: refuseUnknown('parameter') },
);

/** The text fields of `POST /api/v1/applications`, which come beside the file. */
export const uploadApplicationSchema = z.strictObject(
  {
    round_id: roundIdSchema.meta(ROUND_ID),
    external_reference: textLineSchema
      .min(1, 'Enter a reference, or leave this field out')
      .max(100, 'Use at most 100 characters')
      .optional()
      .meta({
        description:
          'Your own name for this application, different for each. It makes repeating the request safe.',
        examples: ['PORTAL-88'],
      }),
  },
  { error: refuseUnknown('field') },
);

/** Body of `POST /api/v1/applications/{id}/payment`. */
export const paymentSchema = z.strictObject(
  {
    reference: recordPaymentSchema.shape.reference.meta({
      description: 'What the payment is called in your own system.',
      examples: ['PAY-1042'],
    }),
  },
  { error: refuseUnknown('field') },
);
