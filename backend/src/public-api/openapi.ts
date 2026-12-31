/**
 * The OpenAPI 3.1 description of the public API. Everything about values comes from the schemas
 * that also check the requests. What is written here is what a schema can't say.
 */
import { WEBHOOK_EVENTS, type ApiKeyAccess, type WebhookEvent } from '@heron/shared';
import { z } from 'zod';
import { webhookPayloadSchema } from '../features/webhooks/webhook-payload.js';
import {
  amountSchema,
  applicationListSchema,
  applicationSchema,
  errorSchema,
  listApplicationsSchema,
  paymentSchema,
  roundListSchema,
  roundSchema,
  uploadApplicationSchema,
} from './schemas.js';

type JsonObject = Record<string, unknown>;

/** What the description refers to by name, instead of repeating it in every answer. */
const COMPONENTS = z
  .registry<{ id: string }>()
  .add(amountSchema, { id: 'Amount' })
  .add(applicationSchema, { id: 'Application' })
  .add(applicationListSchema, { id: 'ApplicationList' })
  .add(roundSchema, { id: 'Round' })
  .add(roundListSchema, { id: 'RoundList' })
  .add(errorSchema, { id: 'Error' })
  .add(webhookPayloadSchema, { id: 'WebhookEvent' });

const INTRODUCTION = `
Lets a partner system follow the grant applications of one organisation, send in new ones and
record that a grant was paid.

## Getting started

1. An Admin of the organisation creates a key on the page **API keys** and gives it to you. It is
   shown only once.
2. Send it with every request: \`Authorization: Bearer hg_...\`.

A **read** key can list and open applications and rounds. A **read and write** key can also send
applications and record payments.

## Limits

Each key can make a certain number of requests in a minute, usually 120. The \`RateLimit\` headers of
every answer say how many are left. Past the limit the answer is \`429\`, and \`Retry-After\` says how
many seconds to wait.

## Repeating a request

If you don't get an answer, send the request again. Nothing happens twice:

- An application with the same \`external_reference\`, file and round is stored once.
- A payment with the same \`reference\` is recorded once.

## Keeping a copy up to date

Store the newest \`updated_at\` that you have seen, and ask for \`changed_since\` one minute earlier. A
change can become visible a moment after its time, and the overlap makes sure that you don't miss it.
Seeing an application twice does no harm. Webhooks tell you sooner, but keep asking now and then: a
webhook can get lost if your system is away for more than a day.

\`late\` follows from the \`closes_at\` of the round. An Admin can extend a round, and that doesn't
change the \`updated_at\` of its applications. If you depend on it, compare their \`received_at\` with
the round.
`.trim();

const SIGNATURE_DESCRIPTION = `
Proves that the request comes from us: \`t=1798621200,v1=5f8a...\`. To check it:

1. Join \`t\`, a full stop and the body exactly as it arrived.
2. Calculate the HMAC-SHA256 of that with the secret of the webhook, in hexadecimal.
3. Compare it with \`v1\`, and refuse the request if \`t\` (in seconds since 1970) is old.
`.trim();

const EVENT_DESCRIPTIONS: Readonly<Record<WebhookEvent, string>> = {
  'application.status_changed': 'An application moved to another state.',
  'application.awarded': 'A grant was awarded. This is a change of state too.',
  'application.disbursed': 'A grant was paid. This is a change of state too.',
};

const EXAMPLE_EVENT = {
  id: '7d0f3c1e-5b7a-4c39-9a52-1f0b6c2d8e44',
  type: 'application.awarded',
  occurred_at: '2026-12-30T09:00:00.000Z',
  data: {
    application_id: 1042,
    external_reference: 'PORTAL-88',
    version: 9,
    state: 'awarded',
    previous_state: 'scored',
    awarded_amount: { minor: 2_000_000, currency: 'GBP' },
  },
} satisfies z.infer<typeof webhookPayloadSchema>;

/** Builds the description. The same every time, so once is enough. */
export function createOpenApiDocument() {
  return {
    openapi: '3.1.0',
    info: { title: 'Heron Grants API', version: '1', description: INTRODUCTION },
    servers: [{ url: '/api/v1' }],
    security: [{ apiKey: [] }],
    tags: [{ name: 'Applications' }, { name: 'Payments' }, { name: 'Rounds' }],
    paths: {
      '/applications': { get: listApplications(), post: uploadApplication() },
      '/applications/{id}': { get: getApplication() },
      '/applications/{id}/payment': { post: recordPayment() },
      '/rounds': { get: listRounds() },
    },
    webhooks: Object.fromEntries(
      WEBHOOK_EVENTS.map((event) => [event, { post: describeWebhook(event) }]),
    ),
    components: {
      securitySchemes: {
        apiKey: {
          type: 'http',
          scheme: 'bearer',
          description: 'Your key, which starts with `hg_`.',
        },
      },
      headers: RATE_LIMIT_HEADERS,
      responses: describeErrors(),
      schemas: describeComponents(),
    },
  };
}

function listApplications(): JsonObject {
  const { properties = {}, required = [] } = describeInput(listApplicationsSchema);
  return {
    operationId: 'listApplications',
    tags: ['Applications'],
    summary: 'List applications',
    description: `Sorted by \`updated_at\` and then \`id\`, the oldest change first. ${needs('read')}`,
    parameters: Object.entries(properties).map(([name, schema]) => {
      const { description, ...rest } = schema as JsonObject;
      return { name, in: 'query', required: required.includes(name), description, schema: rest };
    }),
    responses: {
      200: answer('One page of applications.', applicationListSchema),
      ...errors('Unauthorized', 'Forbidden', 'Invalid', 'TooManyRequests'),
    },
  };
}

function uploadApplication(): JsonObject {
  const fields = describeInput(uploadApplicationSchema);
  const file = {
    type: 'string',
    format: 'binary',
    description: 'The application as a PDF of at most 10 MB.',
  };
  return {
    operationId: 'createApplication',
    tags: ['Applications'],
    summary: 'Send an application',
    description: `Its values are read from the PDF a moment later, so most of them are \`null\` in the answer. A round that has closed still takes it, and it is \`late\` then. ${needs('read_write')}`,
    requestBody: {
      required: true,
      content: {
        'multipart/form-data': {
          schema: {
            ...fields,
            properties: { file, ...fields.properties },
            required: ['file', ...(fields.required ?? [])],
          },
          encoding: { file: { contentType: 'application/pdf' } },
        },
      },
    },
    responses: {
      200: answer(
        'You had sent this one before. Here it is again, and nothing was stored twice.',
        applicationSchema,
      ),
      201: answer('The new application.', applicationSchema, {
        Location: { description: 'Its address.', schema: { type: 'string' } },
      }),
      ...errors('Malformed', 'Unauthorized', 'Forbidden'),
      409: refusal('The reference belongs to an application with another file or round.', {
        external_reference_used:
          'This external reference belongs to an application with another file or round',
      }),
      ...errors('TooLarge', 'NotAPdf', 'Invalid', 'TooManyRequests'),
    },
  };
}

function getApplication(): JsonObject {
  return {
    operationId: 'getApplication',
    tags: ['Applications'],
    summary: 'Get one application',
    description: needs('read'),
    parameters: [APPLICATION_ID],
    responses: {
      200: answer('The application.', applicationSchema),
      ...errors('Unauthorized', 'Forbidden', 'NotFound', 'TooManyRequests'),
    },
  };
}

function recordPayment(): JsonObject {
  return {
    operationId: 'recordPayment',
    tags: ['Payments'],
    summary: 'Record that a grant was paid',
    description: `Moves an \`awarded\` application to \`disbursed\`. It doesn't send any money. ${needs('read_write')}`,
    parameters: [APPLICATION_ID],
    requestBody: {
      required: true,
      content: { 'application/json': { schema: describeInput(paymentSchema) } },
    },
    responses: {
      200: answer('The application, which is now `disbursed`.', applicationSchema),
      ...errors('Malformed', 'Unauthorized', 'Forbidden', 'NotFound'),
      409: refusal('The application is not `awarded`, or was paid with another reference.', {
        wrong_state: 'Only an awarded application can be paid',
        already_paid: 'This grant has already been paid, with another payment reference',
      }),
      ...errors('Invalid', 'TooManyRequests'),
    },
  };
}

function listRounds(): JsonObject {
  return {
    operationId: 'listRounds',
    tags: ['Rounds'],
    summary: 'List funding rounds',
    description: `All of them, because there are few. ${needs('read')}`,
    responses: {
      200: answer('The rounds.', roundListSchema),
      ...errors('Unauthorized', 'Forbidden', 'TooManyRequests'),
    },
  };
}

function describeWebhook(event: WebhookEvent): JsonObject {
  return {
    operationId: `on.${event}`,
    summary: EVENT_DESCRIPTIONS[event],
    description:
      'We send this to every address that an Admin registered for the event on the page **Webhooks**. Events can arrive in another order: the one with the highest `data.version` is the newest.',
    security: [],
    parameters: [
      {
        name: 'Heron-Event-Id',
        in: 'header',
        required: true,
        description:
          'The `id` of the event. It stays the same when we try again, so you can skip an event that you know already.',
        schema: { type: 'string', format: 'uuid' },
      },
      {
        name: 'Heron-Signature',
        in: 'header',
        required: true,
        description: SIGNATURE_DESCRIPTION,
        schema: { type: 'string' },
      },
    ],
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: referenceTo(webhookPayloadSchema),
          example: { ...EXAMPLE_EVENT, ...examplesOf(event) },
        },
      },
    },
    responses: {
      '2XX': {
        description:
          'You have received it. Without such an answer within 10 seconds we try again, for about a day.',
      },
    },
  };
}

function examplesOf(event: WebhookEvent) {
  if (event !== 'application.disbursed') return { type: event };
  const data = {
    ...EXAMPLE_EVENT.data,
    version: 10,
    state: 'disbursed',
    previous_state: 'awarded',
  };
  return { type: event, data };
}

const APPLICATION_ID = {
  name: 'id',
  in: 'path',
  required: true,
  description: 'The `id` of the application.',
  schema: { type: 'integer', examples: [1042] },
};

/** What every answer to a request with a valid key says about the limit. */
const RATE_LIMIT_HEADERS = {
  'RateLimit-Limit': {
    description: 'How many requests this key can make in a minute.',
    schema: { type: 'integer', examples: [120] },
  },
  'RateLimit-Remaining': {
    description: 'How many of them are left.',
    schema: { type: 'integer', examples: [119] },
  },
  'RateLimit-Reset': {
    description: 'In how many seconds the count starts again.',
    schema: { type: 'integer', examples: [60] },
  },
};

const RATE_LIMIT_REFERENCES = Object.fromEntries(
  Object.keys(RATE_LIMIT_HEADERS).map((name) => [name, { $ref: `#/components/headers/${name}` }]),
);

const RETRY_AFTER = {
  'Retry-After': {
    description: 'How many seconds to wait.',
    schema: { type: 'integer', examples: [42] },
  },
};

/** The refusals that mean the same at every address. A 409 is described where it can happen. */
function describeErrors() {
  return {
    Malformed: refusal('The request could not be read.', {
      malformed_request: 'The request could not be read',
    }),
    Unauthorized: {
      ...refusal('There is no key, or it is wrong or has been revoked.', {
        invalid_api_key: 'This API key is wrong or has been revoked',
        missing_api_key: 'Send your API key in the header "Authorization: Bearer hg_..."',
      }),
      // Without a valid key there is no limit to tell about.
      headers: {},
    },
    Forbidden: refusal('This key can only read.', {
      not_allowed: 'You are not allowed to do this',
    }),
    NotFound: refusal('The organisation of this key has no such application.', {
      not_found: "This application doesn't exist",
    }),
    TooLarge: refusal('The file is larger than 10 MB.', {
      file_too_large: 'This file is larger than 10 MB, which is the most we accept',
    }),
    NotAPdf: refusal('The file is not a PDF.', { not_a_pdf: 'This file is not a PDF' }),
    Invalid: refusal('A value is wrong. `details.fields` has a message for each.', {
      validation_failed: 'Some values are not valid',
    }),
    TooManyRequests: {
      ...refusal('This key, or your network address with wrong keys, has made too many requests.', {
        rate_limit_exceeded: 'This key may make 120 requests a minute. Try again in 42 seconds.',
        too_many_attempts: 'Too many attempts. Try again in 15 minutes.',
      }),
      headers: { ...RATE_LIMIT_REFERENCES, ...RETRY_AFTER },
    },
  };
}

type ErrorName = keyof ReturnType<typeof describeErrors>;

const STATUS_OF_ERROR: Readonly<Record<ErrorName, number>> = {
  Malformed: 400,
  Unauthorized: 401,
  Forbidden: 403,
  NotFound: 404,
  TooLarge: 413,
  NotAPdf: 415,
  Invalid: 422,
  TooManyRequests: 429,
};

function errors(...names: readonly ErrorName[]): JsonObject {
  return Object.fromEntries(
    names.map((name) => [STATUS_OF_ERROR[name], { $ref: `#/components/responses/${name}` }]),
  );
}

/** A refusal, with the message that comes with each code it can have. */
function refusal(description: string, messages: Record<string, string>): JsonObject {
  const examples = Object.entries(messages).map(([code, message]) => {
    const error = { code, message, request_id: '0b7c9a52-3f1e-4d6b-8c27-5e9a1b4f7d30' };
    return [code, { value: { error } satisfies z.infer<typeof errorSchema> }];
  });
  return {
    description,
    headers: RATE_LIMIT_REFERENCES,
    content: {
      'application/json': {
        schema: referenceTo(errorSchema),
        examples: Object.fromEntries(examples) as JsonObject,
      },
    },
  };
}

function answer(description: string, schema: z.ZodType, headers: JsonObject = {}): JsonObject {
  return {
    description,
    headers: { ...headers, ...RATE_LIMIT_REFERENCES },
    content: { 'application/json': { schema: referenceTo(schema) } },
  };
}

function needs(access: ApiKeyAccess): string {
  return access === 'read' ? 'Any key can do this.' : 'Needs a **read and write** key.';
}

function addressOf(id: string): string {
  return `#/components/schemas/${id}`;
}

function referenceTo(schema: z.ZodType): JsonObject {
  const component = COMPONENTS.get(schema);
  if (!component) throw new Error('This schema has no name in COMPONENTS');
  return { $ref: addressOf(component.id) };
}

function describeComponents(): JsonObject {
  const { schemas } = z.toJSONSchema(COMPONENTS, {
    uri: addressOf,
    override({ jsonSchema }) {
      simplify(jsonSchema);
      // We may add fields to an answer later, and a partner's system has to accept that.
      delete jsonSchema.additionalProperties;
    },
  });
  return Object.fromEntries(Object.entries(schemas).map(([id, schema]) => [id, asPart(schema)]));
}

/** Describes what partners send, before the schema has turned it into other types. */
function describeInput(schema: z.ZodObject): z.core.JSONSchema.BaseSchema {
  return asPart(
    z.toJSONSchema(schema, { io: 'input', override: ({ jsonSchema }) => simplify(jsonSchema) }),
  );
}

/** Leaves out what follows from the format or from JSON itself, and only makes it hard to read. */
function simplify(schema: z.core.JSONSchema.BaseSchema): void {
  if (schema.format === 'date-time' || schema.format === 'uuid') delete schema.pattern;
  if (schema.maximum === Number.MAX_SAFE_INTEGER) delete schema.maximum;
}

/** Leaves out what only a JSON Schema in a document of its own needs. */
function asPart({
  $schema: _dialect,
  $id: _address,
  ...schema
}: z.core.JSONSchema.BaseSchema): z.core.JSONSchema.BaseSchema {
  return schema;
}
