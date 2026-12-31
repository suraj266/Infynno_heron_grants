import type { CurrentUser, UpdateProfileInput } from '@heron/shared';
import { mutationOptions } from '@tanstack/react-query';
import { request } from './client';
import { updateSessionUser } from './session';

/** Changes the signed-in user's own timezone or password. */
export const updateProfileMutation = mutationOptions({
  mutationFn: (input: UpdateProfileInput) =>
    request<CurrentUser>('PATCH', '/api/me', { body: input }),
  onSuccess: (user, _input, _result, { client }) => updateSessionUser(client, user),
});
