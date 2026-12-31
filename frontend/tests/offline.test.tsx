import { onlineManager } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PAGES } from '../src/router';
import { ok, startFakeApi } from './support/fakeApi';
import { notesPage } from './support/notesPage';
import { renderApp } from './support/renderApp';
import { officer } from './support/users';

/** What the browser does when it believes the connection is gone, or back. */
function announce(event: 'offline' | 'online') {
  window.dispatchEvent(new Event(event));
}

describe('when the browser says it is offline', () => {
  // TanStack Query remembers it for the whole file.
  afterEach(() => onlineManager.setOnline(true));

  it('asks the API anyway, because the browser can be wrong', async () => {
    startFakeApi(officer).on('GET /api/notes', () => ok({ text: 'Call the school' }));
    const { user } = renderApp('/', [...PAGES, notesPage]);
    const link = await screen.findByRole('link', { name: 'Notes' });

    announce('offline');
    await user.click(link);

    expect(await screen.findByText('Call the school')).toBeInTheDocument();
  });

  it('says that a change was not saved, and does not send it later', async () => {
    const api = startFakeApi(officer);
    api.on('PATCH /api/me', () => Promise.reject(new TypeError('Failed to fetch')));
    const { user } = renderApp('/profile');
    const button = await screen.findByRole('button', { name: 'Save timezone' });

    announce('offline');
    await user.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent("Heron Grants can't be reached.");
    expect(button).toHaveTextContent('Save timezone');

    api.on('PATCH /api/me', () => ok(officer));
    announce('online');
    await user.click(screen.getByRole('link', { name: 'Dashboard' }));
    await screen.findByText('Your account');
    expect(api.received('PATCH /api/me')).toHaveLength(1);
  });

  it('refreshes the page when the connection is back', async () => {
    const api = startFakeApi(officer);
    api.on('GET /api/notes', () => ok({ text: 'Call the school' }));
    renderApp('/notes', [...PAGES, notesPage]);
    await screen.findByText('Call the school');

    api.on('GET /api/notes', () => ok({ text: 'Visit the school' }));
    announce('offline');
    announce('online');

    expect(await screen.findByText('Visit the school')).toBeInTheDocument();
  });
});
