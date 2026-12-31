import type { User } from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { admin, officer } from './support/users';

const tom: User = {
  id: admin.id,
  name: 'Tom Whitfield',
  email: 'tom@riverside.example',
  role: 'admin',
  timezone: 'Europe/London',
  deactivatedAt: null,
  createdAt: '2026-10-05T09:00:00.000Z',
};
const priya: User = {
  ...tom,
  id: 3,
  name: 'Priya Nair',
  email: 'priya@riverside.example',
  role: 'reviewer',
};
const sam: User = {
  ...tom,
  id: 4,
  name: 'Sam Carter',
  email: 'sam@riverside.example',
  role: 'officer',
  deactivatedAt: '2026-12-01T10:00:00.000Z',
};

function startUsersApi() {
  const api = startFakeApi(admin);
  api.on('GET /api/users', () => ok([tom, priya, sam]));
  return api;
}

async function openUser(user: UserEvent, name: string) {
  await user.click(await screen.findByRole('button', { name: new RegExp(`^${name}`) }));
  return within(screen.getByRole('dialog', { name }));
}

const lastAdmin = () =>
  refusal(409, 'This is the only active Admin. Make someone else an Admin first.', {
    code: 'last_admin',
  });

describe('the list of users', () => {
  it('shows the role of each person and whether they can sign in', async () => {
    startUsersApi();
    renderApp('/users');

    await screen.findByText('Priya Nair');
    const [, first, second, third] = within(
      screen.getByRole('table', { name: 'Users' }),
    ).getAllByRole('row');
    expect(first).toHaveTextContent('Tom WhitfieldYoutom@riverside.exampleAdminActive');
    expect(second).toHaveTextContent('Priya Nairpriya@riverside.exampleReviewerActive');
    expect(third).toHaveTextContent('Sam Cartersam@riverside.exampleOfficerDeactivated');
  });

  it('is not for people without the permission', async () => {
    const api = startFakeApi(officer);
    renderApp('/users');

    expect(await screen.findByText("You can't open this page")).toBeInTheDocument();
    expect(api.received('GET /api/users')).toHaveLength(0);
  });
});

describe('adding a user', () => {
  async function openNewUser(user: UserEvent) {
    await user.click(await screen.findByRole('button', { name: 'New user' }));
    return within(screen.getByRole('dialog', { name: 'New user' }));
  }

  it('starts with the least access, and suggests a password to copy', async () => {
    const api = startUsersApi();
    api.on('POST /api/users', () => ok(priya));
    const { user } = renderApp('/users');
    const drawer = await openNewUser(user);
    const password = drawer.getByLabelText('First password');
    expect(drawer.getByRole('radio', { name: 'Reviewer' })).toBeChecked();
    expect(drawer.getByRole('radio', { name: 'Officer' })).toHaveAccessibleDescription(
      /^Uploads and checks applications/,
    );

    await user.type(drawer.getByLabelText('Name'), 'Priya Nair');
    await user.type(drawer.getByLabelText('Email'), 'priya@riverside.example');
    await user.click(drawer.getByRole('radio', { name: 'Officer' }));
    await user.click(drawer.getByRole('button', { name: 'Suggest a strong password' }));
    const suggested = await waitForValue(password);
    expect(suggested).toMatch(/^[0-9a-z]{5}(-[0-9a-z]{5}){3}$/);
    await user.click(drawer.getByRole('button', { name: 'Copy password' }));
    expect(await drawer.findByText('Password copied.')).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(suggested);

    await user.click(drawer.getByRole('button', { name: 'Add user' }));
    expect(await screen.findByText('Priya Nair can sign in now.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.received('POST /api/users')).toEqual([
      {
        name: 'Priya Nair',
        email: 'priya@riverside.example',
        role: 'officer',
        password: suggested,
      },
    ]);
  });

  it('suggests another password every time', async () => {
    startUsersApi();
    const { user } = renderApp('/users');
    const drawer = await openNewUser(user);
    const password = drawer.getByLabelText('First password');
    const suggest = drawer.getByRole('button', { name: 'Suggest a strong password' });

    await user.click(suggest);
    const first = await waitForValue(password);
    await user.click(suggest);

    expect(password).not.toHaveValue(first);
  });

  it('says how to copy the password when the browser does not allow it', async () => {
    startUsersApi();
    const { user } = renderApp('/users');
    const drawer = await openNewUser(user);
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Not allowed'));

    await user.type(drawer.getByLabelText('First password'), 'a long enough phrase');
    await user.click(drawer.getByRole('button', { name: 'Copy password' }));

    expect(await drawer.findByRole('alert')).toHaveTextContent(/Show the password, then select/);
  });

  it('shows at the email why it was refused, and keeps the rest', async () => {
    const api = startUsersApi();
    api.on('POST /api/users', () =>
      refusal(422, 'Some values are not valid', {
        details: { fields: { email: "This email address can't be used" } },
      }),
    );
    const { user } = renderApp('/users');
    const drawer = await openNewUser(user);

    await user.type(drawer.getByLabelText('Name'), 'Priya Nair');
    await user.type(drawer.getByLabelText('Email'), 'tom@riverside.example');
    await user.type(drawer.getByLabelText('First password'), 'a long enough phrase');
    await user.click(drawer.getByRole('button', { name: 'Add user' }));

    await drawer.findByText("This email address can't be used");
    expect(drawer.getByLabelText('Email')).toBeInvalid();
    expect(drawer.getByLabelText('First password')).toHaveValue('a long enough phrase');
  });
});

describe('changing a user', () => {
  it('sends only what was changed here', async () => {
    const api = startUsersApi();
    api.on('PATCH /api/users/3', () => ok(priya));
    const { user } = renderApp('/users');

    let drawer = await openUser(user, 'Priya Nair');
    await user.type(drawer.getByLabelText('Name'), '-Jones');
    await user.click(drawer.getByRole('button', { name: 'Save user' }));
    await screen.findByText('Priya Nair saved.');
    drawer = await openUser(user, 'Priya Nair');
    await user.click(drawer.getByRole('radio', { name: 'Officer' }));
    await user.click(drawer.getByRole('button', { name: 'Save user' }));

    await waitFor(() =>
      expect(api.received('PATCH /api/users/3')).toEqual([
        { name: 'Priya Nair-Jones' },
        { role: 'officer' },
      ]),
    );
  });

  it('closes without a request when nothing was changed', async () => {
    const api = startUsersApi();
    const { user } = renderApp('/users');
    const drawer = await openUser(user, 'Priya Nair');

    await user.click(drawer.getByRole('button', { name: 'Save user' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.received('PATCH /api/users/3')).toHaveLength(0);
  });

  it('explains that the last Admin has to stay one', async () => {
    startUsersApi().on('PATCH /api/users/2', lastAdmin);
    const { user } = renderApp('/users');
    const drawer = await openUser(user, 'Tom Whitfield');

    await user.click(drawer.getByRole('radio', { name: 'Reviewer' }));
    await user.click(drawer.getByRole('button', { name: 'Save user' }));

    expect(await drawer.findByRole('alert')).toHaveTextContent(
      'This is the only active Admin. Make someone else an Admin first.',
    );
  });

  it('takes away at once what someone may no longer do after changing their own role', async () => {
    const api = startUsersApi();
    api.on('PATCH /api/users/2', () => {
      api.on('GET /api/session', () => ok({ ...officer, id: admin.id }));
      return ok({ ...tom, role: 'officer' });
    });
    const { user } = renderApp('/users');
    const drawer = await openUser(user, 'Tom Whitfield');

    await user.click(drawer.getByRole('radio', { name: 'Officer' }));
    await user.click(drawer.getByRole('button', { name: 'Save user' }));

    expect(await screen.findByText("You can't open this page")).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Users' })).not.toBeInTheDocument();
  });
});

describe('deactivating and reactivating', () => {
  it('says what happens and asks first', async () => {
    const api = startUsersApi();
    api.on('PATCH /api/users/3', () => ok({ ...priya, deactivatedAt: '2026-12-30T10:00:00.000Z' }));
    const { user } = renderApp('/users');
    const drawer = await openUser(user, 'Priya Nair');

    await user.click(drawer.getByRole('button', { name: 'Deactivate' }));
    const question = within(screen.getByRole('dialog', { name: 'Deactivate Priya Nair?' }));
    expect(question.getByText(/Reviews they have submitted still count/)).toBeInTheDocument();
    expect(api.received('PATCH /api/users/3')).toHaveLength(0);

    await user.click(question.getByRole('button', { name: 'Deactivate' }));
    expect(await screen.findByText('Priya Nair is deactivated.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.received('PATCH /api/users/3')).toEqual([{ active: false }]);
  });

  it('warns people about their own account, and explains why the last Admin has to stay', async () => {
    startUsersApi().on('PATCH /api/users/2', lastAdmin);
    const { user } = renderApp('/users');
    const drawer = await openUser(user, 'Tom Whitfield');

    await user.click(drawer.getByRole('button', { name: 'Deactivate' }));
    const question = within(screen.getByRole('dialog', { name: 'Deactivate Tom Whitfield?' }));
    expect(question.getByText(/This is your own account/)).toBeInTheDocument();
    await user.click(question.getByRole('button', { name: 'Deactivate' }));

    expect(await question.findByRole('alert')).toHaveTextContent('This is the only active Admin.');
  });

  it('lets someone sign in again', async () => {
    const api = startUsersApi();
    api.on('PATCH /api/users/4', () => ok({ ...sam, deactivatedAt: null }));
    const { user } = renderApp('/users');
    const drawer = await openUser(user, 'Sam Carter');
    expect(drawer.getByText(/^Deactivated on 1 Dec 2026\./)).toBeInTheDocument();

    await user.click(drawer.getByRole('button', { name: 'Reactivate' }));

    expect(await screen.findByText('Sam Carter can sign in again.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.received('PATCH /api/users/4')).toEqual([{ active: true }]);
  });
});

/** What is in a field, once there is something in it. */
async function waitForValue(field: HTMLElement): Promise<string> {
  await waitFor(() => expect(field).not.toHaveValue(''));
  return field instanceof HTMLInputElement ? field.value : '';
}
