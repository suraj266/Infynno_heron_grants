import type { ApplicationExport } from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { aList, anApplication } from './support/applications';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { officer } from './support/users';

/** An export that is waiting for a worker. Each test says what differs. */
function anExport(differences: Partial<ApplicationExport> = {}): ApplicationExport {
  return {
    id: 7,
    status: 'queued',
    rowsWritten: 0,
    filters: ['Round: Spring 2027', 'State: Submitted'],
    createdAt: '2026-12-28T20:30:00.000Z',
    finishedAt: null,
    expiresAt: null,
    ...differences,
  };
}

const readyExport = anExport({
  status: 'ready',
  rowsWritten: 7_453,
  finishedAt: '2026-12-28T20:31:00.000Z',
  expiresAt: '2027-01-04T20:31:00.000Z',
});

/** An API with one application in the list and these exports. */
function startExportsApi(exports: ApplicationExport[] = []) {
  const api = startFakeApi(officer);
  api.on('GET /api/applications', () => ok(aList([anApplication()])));
  api.on('GET /api/exports', () => ok(exports));
  return api;
}

const drawer = () => screen.findByRole('dialog', { name: 'Exports' });

describe('Exporting the application list', () => {
  it('starts an export with the filters and order of the list, and shows it', async () => {
    const api = startExportsApi();
    api.on('POST /api/exports', () => {
      api.on('GET /api/exports', () => ok([anExport()]));
      return Response.json(anExport(), { status: 202 });
    });
    const { user, currentPath } = renderApp(
      '/applications?round=3&state=submitted&sort=score&cursor=page-2',
    );

    await user.click(await screen.findByRole('button', { name: 'Export CSV' }));

    const waiting = await within(await drawer()).findByRole('listitem');
    expect(waiting).toHaveTextContent('Round: Spring 2027, State: Submitted');
    expect(waiting).toHaveTextContent('Waiting');
    expect(api.received('POST /api/exports')).toEqual([
      { round: 3, state: 'submitted', sort: 'score', direction: 'desc' },
    ]);
    expect(currentPath()).toBe(
      '/applications/exports?round=3&state=submitted&sort=score&cursor=page-2',
    );
  });

  it('says why an export could not be started, and stays on the list', async () => {
    const api = startExportsApi();
    api.on('POST /api/exports', () => refusal(429, 'Too many requests. Wait a moment.'));
    const { user, currentPath } = renderApp('/applications');

    await user.click(await screen.findByRole('button', { name: 'Export CSV' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests.');
    expect(currentPath()).toBe('/applications');
  });
});

describe('The exports drawer', () => {
  it('follows a file until it is ready, and then stops asking', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = startExportsApi([anExport({ status: 'running', rowsWritten: 5_000 })]);
    renderApp('/applications/exports');
    const item = await within(await drawer()).findByRole('listitem');
    expect(item).toHaveTextContent('5,000 applications so far');
    expect(within(item).queryByRole('link')).not.toBeInTheDocument();

    api.on('GET /api/exports', () => ok([readyExport]));
    await vi.advanceTimersByTimeAsync(2_000);

    const link = await screen.findByRole('link', { name: 'Download CSV of 29 Dec 2026, 05:30' });
    expect(link).toHaveAttribute('href', '/api/exports/7/file');
    expect(item).toHaveTextContent('7,453 applications');
    // By the clock of the user, who is in Tokyo.
    expect(item).toHaveTextContent('Until 5 Jan 2027, 05:31');
    const asked = api.received('GET /api/exports').length;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(api.received('GET /api/exports')).toHaveLength(asked);
  });

  it('says what to do about one that failed', async () => {
    startExportsApi([anExport({ status: 'failed', filters: [] })]);
    renderApp('/applications/exports');

    const item = await within(await drawer()).findByRole('listitem');
    expect(item).toHaveTextContent('All applications');
    expect(item).toHaveTextContent('Start the export again from the list.');
  });

  it('can be opened from the list to come back to earlier files', async () => {
    startExportsApi([readyExport]);
    const { user, currentPath } = renderApp('/applications?state=submitted');

    await user.click(await screen.findByRole('link', { name: 'Exports' }));
    await within(await drawer()).findByRole('link', { name: /Download CSV/ });
    await user.click(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(currentPath()).toBe('/applications?state=submitted'));
  });
});
