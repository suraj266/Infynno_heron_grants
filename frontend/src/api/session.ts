import type { CurrentUser, SignInInput } from '@heron/shared';
import {
  mutationOptions,
  queryOptions,
  type QueryClient,
  type QueryFunctionContext,
} from '@tanstack/react-query';
import { request } from './client';
import { isUnauthorised } from './errors';

/**
 * Who is signed in, or why nobody is:
 * - `none`: there was no session when the app was opened.
 * - `expired`: the API stopped accepting the session, so the person should come back to the
 *   same page after signing in.
 * - `signed_out`: they chose to leave, so whoever signs in next starts at the dashboard.
 */
export type Session =
  { status: 'signed_in'; user: CurrentUser } | { status: 'none' | 'expired' | 'signed_out' };

const SESSION_KEY = ['session'];

/** One channel for the whole tab, because a channel doesn't hear its own messages. */
const otherTabs = new BroadcastChannel('heron-grants.session');

/** The session, as the API last reported it. Pages use `useCurrentUser` instead. */
export const sessionQuery = queryOptions({
  queryKey: SESSION_KEY,
  queryFn: loadSession,
  // Returning to the tab after this long also picks up a changed role.
  staleTime: 60_000,
});

/** Signs in and starts with an empty cache. */
export const signInMutation = mutationOptions({
  mutationFn: (input: SignInInput) => request<CurrentUser>('POST', '/api/session', { body: input }),
  onSuccess: (user, _input, _result, { client }) =>
    replaceSession(client, { status: 'signed_in', user }),
});

/** Signs out and forgets everything that was loaded. */
export const signOutMutation = mutationOptions({
  mutationFn: async () => {
    try {
      await request<undefined>('DELETE', '/api/session');
    } catch (error) {
      // The session had already ended, which is what was asked for.
      if (!isUnauthorised(error)) throw error;
    }
  },
  onSuccess: (_data, _input, _result, { client }) =>
    replaceSession(client, { status: 'signed_out' }),
});

/** Shows a change to the signed-in user, such as a new timezone, everywhere at once. */
export async function updateSessionUser(client: QueryClient, user: CurrentUser): Promise<void> {
  // An older answer that is still on its way must not overwrite this one.
  await client.cancelQueries({ queryKey: SESSION_KEY });
  // Someone else may have signed in from another tab, so that this change was made as them.
  forgetDataOfOthers(client, user);
  client.setQueryData<Session>(SESSION_KEY, { status: 'signed_in', user });
}

/** Records that the API no longer accepts the session. The app then asks the person to sign in. */
export function expireSession(client: QueryClient): void {
  // A wrong password on the sign-in page is a 401 too, but no session ended there.
  if (currentSession(client)?.status !== 'signed_in') return;
  client.setQueryData<Session>(SESSION_KEY, { status: 'expired' });
  tellOtherTabs();
}

/**
 * Loads the session again when another tab reports a change to it. The tabs share one cookie, so
 * without this a change made here could land on the account of whoever signed in there.
 */
export function followOtherTabs(client: QueryClient): void {
  // Loading never sends a message itself, so two tabs can't keep answering each other.
  otherTabs.onmessage = () => void client.invalidateQueries({ queryKey: SESSION_KEY });
}

function tellOtherTabs(): void {
  // What changed isn't said: only the API knows whose session it is now.
  otherTabs.postMessage('changed');
}

async function loadSession({ client, signal }: QueryFunctionContext): Promise<Session> {
  try {
    const user = await request<CurrentUser>('GET', '/api/session', { signal });
    forgetDataOfOthers(client, user);
    return { status: 'signed_in', user };
  } catch (error) {
    if (!isUnauthorised(error)) throw error;
    const previous = currentSession(client);
    if (previous === undefined) return { status: 'none' };
    return previous.status === 'signed_in' ? { status: 'expired' } : previous;
  }
}

async function replaceSession(client: QueryClient, session: Session): Promise<void> {
  await client.cancelQueries();
  forgetLoadedData(client);
  client.setQueryData<Session>(SESSION_KEY, session);
  tellOtherTabs();
}

function currentSession(client: QueryClient): Session | undefined {
  return client.getQueryData<Session>(SESSION_KEY);
}

/**
 * One person's data must never be shown to the next. What is loaded stays only while the same
 * person is signed in: after any other session, nobody can tell whose data it is.
 */
function forgetDataOfOthers(client: QueryClient, user: CurrentUser): void {
  const session = currentSession(client);
  if (session?.status !== 'signed_in' || session.user.id !== user.id) forgetLoadedData(client);
}

function forgetLoadedData(client: QueryClient): void {
  // The session itself stays: components are watching that entry, and `clear()` would cut them off.
  client.removeQueries({ predicate: ({ queryKey }) => queryKey[0] !== SESSION_KEY[0] });
}
