import { updateSettingsSchema, type OrganisationSettings } from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { admin, officer } from './support/users';

const settings: OrganisationSettings = {
  name: 'Riverside Community Foundation',
  timezone: 'Europe/London',
  currency: 'GBP',
  defaultClosingTime: '17:00',
  version: 1,
};

/** An API that keeps the settings, as the real one does. */
function startSettingsApi() {
  const api = startFakeApi(admin);
  let saved = settings;
  api.on('GET /api/settings', () => ok(saved));
  api.on('PATCH /api/settings', (body) => {
    saved = { ...saved, ...updateSettingsSchema.parse(body), version: saved.version + 1 };
    return ok(saved);
  });
  return api;
}

const saveButton = () => screen.getByRole('button', { name: 'Save settings' });

describe('organisation settings', () => {
  it('says at each one what a change does', async () => {
    startSettingsApi();
    renderApp('/settings');

    expect(await screen.findByLabelText('Timezone')).toHaveAccessibleDescription(
      /^Europe\/London: .* 17:00 stays 17:00, but in the new timezone/,
    );
    expect(screen.getByLabelText('Currency')).toHaveAccessibleDescription(
      /Existing rounds keep theirs.* check the amounts in your review rules/,
    );
    expect(screen.getByLabelText('Default closing time')).toHaveAccessibleDescription(
      /when someone adds a round/,
    );
  });

  it('lists each currency with its symbol and name', async () => {
    startSettingsApi();
    renderApp('/settings');

    const currency = await screen.findByLabelText('Currency');
    const options = within(currency).getAllByRole('option');
    expect(options.map(({ textContent }) => textContent)).toEqual(
      expect.arrayContaining([
        'EUR (€) – Euro',
        'GBP (£) – British Pound',
        'INR (₹) – Indian Rupee',
      ]),
    );
  });

  it('can be saved twice in a row, each time with the version that was saved last', async () => {
    const api = startSettingsApi();
    const { user } = renderApp('/settings');

    await user.selectOptions(await screen.findByLabelText('Currency'), 'EUR');
    await user.click(saveButton());
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Timezone'), 'Europe/Paris');
    expect(screen.queryByText('Settings saved.')).not.toBeInTheDocument();
    await user.click(saveButton());
    expect(await screen.findByText('Settings saved.')).toBeInTheDocument();

    expect(api.received('PATCH /api/settings')).toEqual([
      { version: 1, timezone: 'Europe/London', currency: 'EUR', defaultClosingTime: '17:00' },
      { version: 2, timezone: 'Europe/Paris', currency: 'EUR', defaultClosingTime: '17:00' },
    ]);
  });

  it('uses them everywhere at once', async () => {
    const api = startSettingsApi();
    api.on('GET /api/rounds', () => ok([]));
    const { user } = renderApp('/settings');

    await user.selectOptions(await screen.findByLabelText('Timezone'), 'Europe/Paris');
    api.on('GET /api/session', () =>
      ok({ ...admin, organisation: { ...admin.organisation, timezone: 'Europe/Paris' } }),
    );
    await user.click(saveButton());
    await screen.findByText('Settings saved.');

    await user.click(screen.getByRole('link', { name: 'Rounds' }));
    expect(await screen.findByText(/by the clock in Europe\/Paris/)).toBeInTheDocument();
  });

  it('shows at the timezone why it was refused', async () => {
    const api = startSettingsApi();
    api.on('PATCH /api/settings', () =>
      refusal(422, 'Some values are not valid', {
        details: { fields: { timezone: 'The round "Spring" would already be closed' } },
      }),
    );
    const { user } = renderApp('/settings');

    await user.selectOptions(await screen.findByLabelText('Timezone'), 'Asia/Tokyo');
    await user.click(saveButton());

    await screen.findByText('The round "Spring" would already be closed');
    expect(screen.getByLabelText('Timezone')).toBeInvalid();
    expect(screen.getByLabelText('Timezone')).toHaveValue('Asia/Tokyo');
  });

  it('offers to reload when someone else changed them first', async () => {
    const api = startSettingsApi();
    api.on('PATCH /api/settings', () =>
      refusal(409, 'Someone else has changed this.', { code: 'stale_version' }),
    );
    const { user } = renderApp('/settings');
    await user.selectOptions(await screen.findByLabelText('Currency'), 'EUR');
    await user.click(saveButton());
    await screen.findByText(/Someone else has changed this\./);
    expect(screen.getByLabelText('Currency')).toHaveValue('EUR');

    api.on('GET /api/settings', () => ok({ ...settings, currency: 'SEK', version: 2 }));
    await user.click(screen.getByRole('button', { name: 'Reload' }));

    await waitFor(() => expect(screen.getByLabelText('Currency')).toHaveValue('SEK'));
  });

  it('is not for people without the permission', async () => {
    const api = startFakeApi(officer);
    renderApp('/settings');

    expect(await screen.findByText("You can't open this page")).toBeInTheDocument();
    expect(api.received('GET /api/settings')).toHaveLength(0);
  });
});
