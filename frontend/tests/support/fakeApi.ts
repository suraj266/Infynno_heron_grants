import type { ApplicationList, CurrentUser, ErrorBody } from '@heron/shared';
import { vi } from 'vitest';

/** Answers one kind of request. Gets the parsed JSON body or the form, and what is behind the "?". */
type Handler = (body: unknown, query: URLSearchParams) => Response | Promise<Response>;

/** A method and path, such as "GET /api/session". */
type Endpoint = `${'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'} /api/${string}`;

/** A successful answer. */
export function ok(body: unknown): Response {
  return Response.json(body);
}

/** A refusal, in the shape every API error has. */
export function refusal(
  status: number,
  message: string,
  {
    code = 'refused',
    details,
    headers,
  }: { code?: string; details?: Record<string, unknown>; headers?: HeadersInit } = {},
): Response {
  const body: ErrorBody = { error: { code, message, details, request_id: 'test' } };
  return Response.json(body, { status, headers });
}

const EMPTY_LIST: ApplicationList = {
  items: [],
  nextCursor: null,
  total: { count: 0, isExact: true },
};

/**
 * Stands in for the API by replacing `fetch`, so that all of our own code runs.
 * It keeps a session the way the real one does. Tests add the other answers they need.
 */
export function startFakeApi(signedInAs?: CurrentUser) {
  let sessionUser = signedInAs;
  const received: { endpoint: string; body: unknown }[] = [];

  const handlers = new Map<string, Handler>([
    ['GET /api/session', () => (sessionUser ? ok(sessionUser) : notSignedIn())],
    // Home, where many tests start, asks for the latest applications and those to review.
    ['GET /api/applications', () => ok(EMPTY_LIST)],
    ['GET /api/applications/to-review', () => ok(EMPTY_LIST)],
    // The application list, which is behind every open application, asks for its filters.
    ['GET /api/applications/filter-options', () => ok({ rounds: [], reviewers: [] })],
    [
      'DELETE /api/session',
      () => {
        sessionUser = undefined;
        return new Response(null, { status: 204 });
      },
    ],
  ]);

  vi.stubGlobal('fetch', async (address: string, init: RequestInit = {}) => {
    const [path, query] = address.split('?');
    const endpoint = `${init.method ?? 'GET'} ${path}`;
    const body: unknown = typeof init.body === 'string' ? JSON.parse(init.body) : init.body;
    received.push({ endpoint, body });
    const handler = handlers.get(endpoint);
    if (!handler) throw new Error(`The test has no answer for ${endpoint}`);
    return handler(body, new URLSearchParams(query));
  });

  return {
    /** Sets the answer to one kind of request. */
    on(endpoint: Endpoint, handler: Handler) {
      handlers.set(endpoint, handler);
    },
    /** Accepts any password from now on, and signs in as this user. */
    acceptSignInAs(user: CurrentUser) {
      handlers.set('POST /api/session', () => {
        sessionUser = user;
        return ok(user);
      });
    },
    /** Ends the session without the app knowing, as when an Admin deactivates the user. */
    endSession() {
      sessionUser = undefined;
    },
    /** The bodies received at one endpoint, oldest first. */
    received(endpoint: Endpoint): unknown[] {
      return received.filter((request) => request.endpoint === endpoint).map(({ body }) => body);
    },
  };
}

/** The API's answer to a request that needs a session and has none. */
export function notSignedIn(): Response {
  return refusal(401, 'Sign in to continue.');
}
