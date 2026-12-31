import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { ApiError, isUnauthorised } from './errors';
import { expireSession, followOtherTabs } from './session';

const MAX_RETRIES = 2;

/**
 * Requests are sent even when the browser believes it is offline. TanStack Query would otherwise
 * hold them back without a word, and send a change later, when the person may have moved on.
 */
const NETWORK_MODE = 'always';

/** Creates the cache for everything loaded from the API, with the rules every request follows. */
export function createQueryClient(): QueryClient {
  function handleError(error: Error): void {
    if (isUnauthorised(error)) expireSession(client);
  }

  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({ onError: handleError }),
    mutationCache: new MutationCache({ onError: handleError }),
    defaultOptions: {
      queries: {
        networkMode: NETWORK_MODE,
        // The network mode above would turn this off.
        refetchOnReconnect: true,
        retry: (failures, error) => failures < MAX_RETRIES && !isRefusal(error),
        // A page with nothing to show hands its error to the nearest error page. When only a
        // refresh fails, the page keeps what it has. A 401 leads to the sign-in page instead.
        throwOnError: (error, query) => query.state.data === undefined && !isUnauthorised(error),
      },
      mutations: {
        networkMode: NETWORK_MODE,
        // A finished mutation still holds what was sent, which can be a password.
        gcTime: 0,
      },
    },
  });
  followOtherTabs(client);
  return client;
}

/** The API understood the request and said no, so asking again would give the same answer. */
function isRefusal(error: Error): boolean {
  return error instanceof ApiError && error.status >= 400 && error.status < 500;
}
