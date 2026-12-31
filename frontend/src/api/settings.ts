import type { OrganisationSettings, UpdateSettingsInput } from '@heron/shared';
import { mutationOptions, queryOptions } from '@tanstack/react-query';
import { request } from './client';

const SETTINGS_KEY = ['settings'];

/** The organisation's settings. For Admins. */
export const settingsQuery = queryOptions({
  queryKey: SETTINGS_KEY,
  queryFn: ({ signal }) => request<OrganisationSettings>('GET', '/api/settings', { signal }),
});

/** Changes the organisation's settings. */
export const updateSettingsMutation = mutationOptions({
  mutationFn: (input: UpdateSettingsInput) =>
    request<OrganisationSettings>('PATCH', '/api/settings', { body: input }),
  onSuccess: (settings, _input, _result, { client }) => {
    client.setQueryData(SETTINGS_KEY, settings);
    // The timezone moves the closing moment of open rounds, and with it which applications are
    // late. The session holds the organisation's timezone and currency too. Nobody waits for all
    // this: the settings are saved, whether or not the rest can be loaded now.
    void client.invalidateQueries();
  },
});
