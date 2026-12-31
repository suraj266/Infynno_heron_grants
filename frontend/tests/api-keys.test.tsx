import type { ApiKey, CreatedApiKey } from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { admin, officer } from './support/users';

const portal: ApiKey = {
  id: 2,
  name: 'Applicant portal',
  prefix: 'hg_Tq3v9Xa',
  access: 'read_write',
  createdAt: '2026-12-01T09:00:00.000Z',
  createdBy: 'Tom Whitfield',
  lastUsedAt: '2026-12-30T14:32:00.000Z',
  revokedAt: null,
};
const oldPortal: ApiKey = {
  ...portal,
  id: 1,
  name: 'Old portal',
  prefix: 'hg_b7PzK1c',
  access: 'read',
  lastUsedAt: null,
  revokedAt: '2026-12-02T09:00:00.000Z',
};
const KEY = 'hg_Tq3v9Xa-only-shown-once';

function startApiKeysApi(initialKeys: ApiKey[] = [portal, oldPortal]) {
  const api = startFakeApi(admin);
  let apiKeys = initialKeys;
  api.on('GET /api/api-keys', () => ok(apiKeys));
  api.on('POST /api/api-keys', () => ok({ ...portal, key: KEY } satisfies CreatedApiKey));
  api.on('DELETE /api/api-keys/2', () => {
    apiKeys = [{ ...portal, revokedAt: '2026-12-31T09:00:00.000Z' }, oldPortal];
    return new Response(null, { status: 204 });
  });
  return api;
}

const revokeButton = { name: 'Revoke the key of Applicant portal' };

describe('the list of keys', () => {
  it('shows what each may do, when it was used, and whether it still works', async () => {
    startApiKeysApi();
    renderApp('/api-keys');

    await screen.findByText('Applicant portal');
    const [, working, revoked] = within(
      screen.getByRole('table', { name: 'API keys' }),
    ).getAllByRole('row');
    expect(working).toHaveTextContent(
      'Applicant portalhg_Tq3v9Xa...Read and write1 Dec 2026by Tom Whitfield30 Dec 2026, 14:32ActiveRevoke',
    );
    expect(revoked).toHaveTextContent(
      'Old portalhg_b7PzK1c...Read1 Dec 2026by Tom WhitfieldNeverRevoked on 2 Dec 2026',
    );
    expect(screen.getAllByRole('button', { name: /^Revoke/ })).toHaveLength(1);
  });

  it('is not for people without the permission', async () => {
    const api = startFakeApi(officer);
    renderApp('/api-keys');
    expect(await screen.findByText("You can't open this page")).toBeInTheDocument();
    expect(api.received('GET /api/api-keys')).toHaveLength(0);
  });
});

describe('a new key', () => {
  async function openNewKey(user: ReturnType<typeof renderApp>['user']) {
    await user.click(await screen.findByRole('button', { name: 'New key' }));
    return within(screen.getByRole('dialog', { name: 'New key' }));
  }

  it('may only read unless the Admin chooses more, and is shown once', async () => {
    const api = startApiKeysApi([]);
    const { user } = renderApp('/api-keys');
    const drawer = await openNewKey(user);
    expect(drawer.getByRole('combobox', { name: 'Access' })).toHaveValue('read');

    await user.type(drawer.getByRole('textbox', { name: 'Name' }), 'Applicant portal');
    await user.selectOptions(drawer.getByRole('combobox', { name: 'Access' }), 'Read and write');
    await user.click(drawer.getByRole('button', { name: 'Make key' }));

    const made = within(await screen.findByRole('dialog', { name: 'Key for Applicant portal' }));
    expect(api.received('POST /api/api-keys')).toEqual([
      { name: 'Applicant portal', access: 'read_write' },
    ]);
    expect(made.getByRole('group', { name: 'Your new key' })).toHaveFocus();
    expect(made.getByText(/can't be shown again/)).toBeInTheDocument();
    expect(made.getByText(KEY)).toBeInTheDocument();
    await user.click(made.getByRole('button', { name: 'Copy key' }));
    expect(await navigator.clipboard.readText()).toBe(KEY);

    await user.click(made.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText(KEY)).not.toBeInTheDocument();
  });

  it('can still be copied by hand when the browser refuses', async () => {
    startApiKeysApi([]);
    const { user } = renderApp('/api-keys');
    const drawer = await openNewKey(user);
    await user.type(drawer.getByRole('textbox', { name: 'Name' }), 'Applicant portal');
    await user.click(drawer.getByRole('button', { name: 'Make key' }));
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Not allowed'));

    await user.click(await screen.findByRole('button', { name: 'Copy key' }));
    expect(await screen.findByText(/Select the key and copy it yourself/)).toBeInTheDocument();
  });

  it('needs a name', async () => {
    const api = startApiKeysApi([]);
    const { user } = renderApp('/api-keys');
    const drawer = await openNewKey(user);
    await user.click(drawer.getByRole('button', { name: 'Make key' }));
    expect(drawer.getByText('Enter a name')).toBeInTheDocument();
    expect(api.received('POST /api/api-keys')).toEqual([]);
  });
});

describe('revoking a key', () => {
  it('happens only after asking, and the list shows it', async () => {
    const api = startApiKeysApi();
    const { user } = renderApp('/api-keys');
    await user.click(await screen.findByRole('button', revokeButton));
    const dialog = within(
      screen.getByRole('dialog', { name: 'Revoke the key of Applicant portal?' }),
    );
    expect(api.received('DELETE /api/api-keys/2')).toHaveLength(0);

    await user.click(dialog.getByRole('button', { name: 'Revoke key' }));

    expect(await screen.findByText('Revoked on 31 Dec 2026')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', revokeButton)).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'All API keys' })).toHaveFocus();
  });

  it('says so when it did not work, and the key stays', async () => {
    const api = startApiKeysApi();
    api.on('DELETE /api/api-keys/2', () => refusal(503, 'Try again in a moment'));
    const { user } = renderApp('/api-keys');
    await user.click(await screen.findByRole('button', revokeButton));
    await user.click(screen.getByRole('button', { name: 'Revoke key' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('button', revokeButton)).toBeInTheDocument();
  });
});
