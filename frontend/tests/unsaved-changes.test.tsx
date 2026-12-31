import type { Applicant, Round, User } from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { springRound } from './support/applications';
import { ok, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { admin } from './support/users';

const priya: User = {
  id: 3,
  name: 'Priya Nair',
  email: 'priya@riverside.example',
  role: 'reviewer',
  timezone: 'Europe/London',
  deactivatedAt: null,
  createdAt: '2026-10-05T09:00:00.000Z',
};
const lantern: Applicant = {
  id: 7,
  name: 'Lantern Reading Project',
  type: 'charity',
  bankAccount: null,
  version: 2,
};

/** Every page with a drawer that has a form, with one record on each. */
function startApi() {
  const api = startFakeApi(admin);
  const rounds: Round[] = [springRound];
  api.on('GET /api/rounds', () => ok(rounds));
  api.on('GET /api/users', () => ok([priya]));
  api.on('GET /api/applicants', () => ok({ items: [lantern], nextCursor: null }));
  api.on('GET /api/settings', () =>
    ok({
      name: 'Riverside Community Foundation',
      timezone: 'Europe/London',
      currency: 'GBP',
      defaultClosingTime: '17:00',
      version: 1,
    }),
  );
  return api;
}

const question = () => screen.findByRole('dialog', { name: 'Discard your changes?' });

describe('What is typed in a drawer', () => {
  it.each([
    { path: '/users', button: 'New user', field: 'Name' },
    { path: '/users', button: /^Priya Nair/, field: 'Name' },
    { path: '/rounds', button: 'New round', field: 'Name' },
    { path: '/rounds', button: 'Edit Spring 2027', field: 'Name' },
    { path: '/applicants', button: 'New applicant', field: 'Name' },
    { path: '/applicants', button: lantern.name, field: 'IBAN' },
  ])('is not lost without asking: $button', async ({ path, button, field }) => {
    startApi();
    const { user } = renderApp(path);
    await user.click(await screen.findByRole('button', { name: button }));
    const input = await screen.findByLabelText(field, { selector: 'dialog *' });
    await user.type(input, 'x');

    await user.keyboard('{Escape}');
    await user.click(within(await question()).getByRole('button', { name: 'Keep editing' }));
    expect(input).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(within(await question()).getByRole('button', { name: 'Discard changes' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('is not lost to the back button either', async () => {
    startApi();
    const { user, currentPath, goBack } = renderApp('/rounds');
    await user.click(await screen.findByRole('link', { name: 'Users' }));
    await user.click(await screen.findByRole('button', { name: 'New user' }));
    await user.type(screen.getByLabelText('Name'), 'Priya');

    await goBack();
    await user.click(within(await question()).getByRole('button', { name: 'Keep editing' }));
    expect(currentPath()).toBe('/users');
    expect(screen.getByLabelText('Name')).toHaveValue('Priya');

    await goBack();
    await user.click(within(await question()).getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(currentPath()).toBe('/rounds'));
  });

  it('is not asked about once it is saved', async () => {
    const api = startApi();
    api.on('PATCH /api/applicants/7', () => ok({ ...lantern, name: 'Lantern', version: 3 }));
    const { user } = renderApp('/applicants');
    await user.click(await screen.findByRole('button', { name: lantern.name }));
    const drawer = within(screen.getByRole('dialog'));
    await user.clear(drawer.getByLabelText('Name'));
    await user.type(drawer.getByLabelText('Name'), 'Lantern');
    await user.click(drawer.getByRole('button', { name: 'Save details' }));
    await drawer.findByText('Details saved.');

    await user.click(drawer.getByRole('button', { name: 'Close' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
