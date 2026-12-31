import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { officer } from './support/users';

/** The part of the profile page with this heading. */
async function panel(name: string) {
  return within(await screen.findByRole('region', { name }));
}

describe('changing the timezone', () => {
  it('saves the choice, announces it, and uses it everywhere', async () => {
    const api = startFakeApi(officer);
    api.on('PATCH /api/me', () => ok({ ...officer, timezone: 'Europe/Paris' }));
    const { user } = renderApp('/profile');
    const timezone = await panel('Timezone');
    const select = timezone.getByLabelText('Your timezone');
    expect(select).toHaveValue('Asia/Tokyo');

    await user.selectOptions(select, 'Europe/Paris');
    expect(select).toHaveAccessibleDescription(/^Europe\/Paris: \d\d:\d\d on /);
    await user.click(timezone.getByRole('button', { name: 'Save timezone' }));

    expect(await timezone.findByText('Timezone saved.')).toBeInTheDocument();
    expect(timezone.getByRole('status')).toHaveTextContent('Timezone saved.');
    expect(api.received('PATCH /api/me')).toEqual([{ timezone: 'Europe/Paris' }]);

    await user.click(screen.getByRole('link', { name: 'Dashboard' }));
    expect(await screen.findByText('Europe/Paris')).toBeInTheDocument();
  });

  it('does not say "saved" next to a choice made after sending', async () => {
    const api = startFakeApi(officer);
    const answer = Promise.withResolvers<Response>();
    api.on('PATCH /api/me', () => answer.promise);
    const { user } = renderApp('/profile');
    const timezone = await panel('Timezone');
    const select = timezone.getByLabelText('Your timezone');

    await user.selectOptions(select, 'Europe/Paris');
    await user.click(timezone.getByRole('button', { name: 'Save timezone' }));
    await user.selectOptions(select, 'Europe/Rome');
    answer.resolve(ok({ ...officer, timezone: 'Europe/Paris' }));

    await timezone.findByRole('button', { name: 'Save timezone' });
    expect(select).toHaveValue('Europe/Rome');
    expect(timezone.queryByText('Timezone saved.')).not.toBeInTheDocument();
    expect(api.received('PATCH /api/me')).toEqual([{ timezone: 'Europe/Paris' }]);
  });
});

describe('changing the password', () => {
  it("shows the API's message at the field it is about", async () => {
    startFakeApi(officer).on('PATCH /api/me', () =>
      refusal(422, 'Some values are not valid.', {
        details: { fields: { 'password.current': 'This is not your current password' } },
      }),
    );
    const { user } = renderApp('/profile');
    const password = await panel('Password');
    const current = password.getByLabelText('Current password');
    const next = password.getByLabelText('New password');

    await user.type(current, 'not my password');
    await user.type(next, 'a long enough phrase');
    await user.click(password.getByRole('button', { name: 'Change password' }));

    await password.findByText('This is not your current password');
    expect(current).toBeInvalid();
    expect(current).toHaveAccessibleDescription('This is not your current password');
    expect(current).toHaveFocus();
    expect(next).toBeValid();
    expect(password.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('checks the new password before sending', async () => {
    const api = startFakeApi(officer);
    const { user } = renderApp('/profile');
    const password = await panel('Password');

    await user.type(password.getByLabelText('Current password'), 'my password');
    await user.type(password.getByLabelText('New password'), 'short');
    await user.click(password.getByRole('button', { name: 'Change password' }));

    expect(password.getByLabelText('New password')).toHaveAccessibleDescription(
      'Use at least 10 characters At least 10 characters.',
    );
    expect(password.getByLabelText('New password')).toHaveFocus();
    expect(api.received('PATCH /api/me')).toHaveLength(0);
  });

  it('empties the fields afterwards, and keeps no password in memory', async () => {
    const api = startFakeApi(officer);
    api.on('PATCH /api/me', () => ok(officer));
    const { user, queryClient } = renderApp('/profile');
    const password = await panel('Password');

    await user.type(password.getByLabelText('Current password'), 'my old password');
    await user.type(password.getByLabelText('New password'), 'a long enough phrase');
    await user.click(password.getByRole('button', { name: 'Change password' }));

    expect(await password.findByText('Password changed.')).toBeInTheDocument();
    expect(password.getByLabelText('Current password')).toHaveValue('');
    expect(password.getByLabelText('New password')).toHaveValue('');
    expect(api.received('PATCH /api/me')).toEqual([
      { password: { current: 'my old password', next: 'a long enough phrase' } },
    ]);

    await user.click(screen.getByRole('link', { name: 'Dashboard' }));
    await screen.findByText('Your account');
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
  });

  it('keeps what was typed after sending', async () => {
    const answer = Promise.withResolvers<Response>();
    startFakeApi(officer).on('PATCH /api/me', () => answer.promise);
    const { user } = renderApp('/profile');
    const password = await panel('Password');
    const next = password.getByLabelText('New password');

    await user.type(password.getByLabelText('Current password'), 'my old password');
    await user.type(next, 'a long enough phrase');
    await user.click(password.getByRole('button', { name: 'Change password' }));
    await user.type(next, ' and more');
    answer.resolve(ok(officer));

    await password.findByRole('button', { name: 'Change password' });
    expect(next).toHaveValue('a long enough phrase and more');
    expect(password.queryByText('Password changed.')).not.toBeInTheDocument();
  });

  it('shows a message about a field the form does not have', async () => {
    startFakeApi(officer).on('PATCH /api/me', () =>
      refusal(422, 'Some values are not valid.', { details: { fields: { nickname: 'Too odd' } } }),
    );
    const { user } = renderApp('/profile');
    const timezone = await panel('Timezone');

    await user.click(timezone.getByRole('button', { name: 'Save timezone' }));

    expect(await timezone.findByRole('alert')).toHaveTextContent('Too odd');
  });
});
