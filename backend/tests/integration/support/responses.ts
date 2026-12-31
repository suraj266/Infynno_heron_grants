import type { ErrorBody } from '@heron/shared';

/** What a refused request says about the reason. */
export function errorOf(response: { body: unknown }): ErrorBody['error'] {
  return (response.body as ErrorBody).error;
}

/** The status and code of a refusal, such as "409 wrong_state". */
export function refusalOf({ status, body }: { status: number; body: unknown }): string {
  return `${status} ${errorOf({ body }).code}`;
}

/** The message at each field, for a request whose values were refused. */
export function fieldsOf(response: { body: unknown }): unknown {
  return errorOf(response).details?.fields;
}
