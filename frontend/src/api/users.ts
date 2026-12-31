import type { CreateUserInput, UpdateUserInput, User } from '@heron/shared';
import { mutationOptions, queryOptions, type QueryClient } from '@tanstack/react-query';
import { request } from './client';
import { sessionQuery } from './session';

const USERS_KEY = ['users'];

/** Everyone in the organisation, including deactivated users. For Admins. */
export const usersQuery = queryOptions({
  queryKey: USERS_KEY,
  queryFn: ({ signal }) => request<User[]>('GET', '/api/users', { signal }),
});

/** Adds a user with a first password. */
export const createUserMutation = mutationOptions({
  mutationFn: (input: CreateUserInput) => request<User>('POST', '/api/users', { body: input }),
  onSuccess: (_user, _input, _result, { client }) => refreshUsers(client),
});

/** Changes a user's name or role, or deactivates or reactivates them. */
export const updateUserMutation = mutationOptions({
  mutationFn: ({ id, ...input }: UpdateUserInput & { id: number }) =>
    request<User>('PATCH', `/api/users/${id}`, { body: input }),
  onSuccess: (_user, _input, _result, { client }) => {
    refreshUsers(client);
    // Admins can change their own name and role too, and the session holds both.
    void client.invalidateQueries({ queryKey: sessionQuery.queryKey });
  },
});

/** Nobody waits for the list: the change is saved, whether or not it can be loaded now. */
function refreshUsers(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: USERS_KEY });
}
