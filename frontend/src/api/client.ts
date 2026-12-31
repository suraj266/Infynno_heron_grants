import { ApiError, errorFromResponse, NO_RESPONSE } from './errors';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

interface RequestOptions {
  /** Sent as JSON, or as a form upload if it is `FormData`, which can hold files. */
  body?: unknown;
  /** Lets TanStack Query stop a request nobody is waiting for any more. */
  signal?: AbortSignal;
}

/**
 * Sends one request to the API and returns its JSON body. Every API call goes through here.
 *
 * `Result` isn't checked while the app runs. The API is built from the same types, so the
 * compiler already keeps the two in step.
 *
 * @throws {ApiError} for every refusal, and when the API can't be reached.
 */
export async function request<Result>(
  method: Method,
  path: string,
  { body, signal }: RequestOptions = {},
): Promise<Result> {
  const response = await send(path, {
    method,
    signal,
    ...encodeBody(body),
  });
  if (!response.ok) throw await errorFromResponse(response);
  // 204 has no body. Callers of such an endpoint use `request<undefined>`.
  return (response.status === 204 ? undefined : await response.json()) as Result;
}

function encodeBody(body: unknown): Pick<RequestInit, 'headers' | 'body'> {
  if (body === undefined) return {};
  // The browser sets the content type itself, because it includes the separator it chose.
  if (body instanceof FormData) return { body };
  return { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

async function send(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(path, init);
  } catch (error) {
    // Stopping a request on purpose isn't a failure to report.
    if (init.signal?.aborted) throw error;
    throw new ApiError({
      status: NO_RESPONSE,
      code: 'no_response',
      message: "Heron Grants can't be reached. Check your connection and try again.",
    });
  }
}

/** Adds filters to an address, leaving out those that aren't set. */
export function withQuery(path: string, query: object): string {
  const parameters = new URLSearchParams();
  for (const [name, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') parameters.set(name, String(value));
  }
  return parameters.size > 0 ? `${path}?${parameters.toString()}` : path;
}
