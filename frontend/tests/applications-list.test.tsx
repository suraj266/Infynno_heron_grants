import type { ApplicationFilterOptions } from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  aList,
  anApplication,
  anUnreadApplication,
  springRound,
  winterRound,
} from './support/applications';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { officer, reviewer } from './support/users';

/** An API that answers every list with the same applications, and remembers what was asked for. */
function startListApi(list = aList([anApplication()])) {
  const queries: Record<string, string>[] = [];
  const api = startFakeApi(officer);
  api.on('GET /api/applications/filter-options', () =>
    ok({
      rounds: [springRound, winterRound].map(({ id, name }) => ({ id, name })),
      reviewers: [{ id: reviewer.id, name: reviewer.name }],
    } satisfies ApplicationFilterOptions),
  );
  api.on('GET /api/applications', (_body, query) => {
    queries.push(Object.fromEntries(query));
    return ok(list);
  });
  return { api, latestQuery: () => queries.at(-1) };
}

const table = () => screen.findByRole('table', { name: 'Applications' });
const row = async (name: RegExp) => within(await table()).findByRole('row', { name });

describe('The application list', () => {
  it('shows what matters about each application, with times by the clock of the user', async () => {
    startListApi(
      aList([
        anApplication({
          isLate: true,
          state: 'scored',
          finalScore: '7.50',
          assignedOfficer: { id: 1, name: 'Amara Okafor' },
        }),
      ]),
    );
    renderApp('/applications');

    const cells = await row(/Harbour Youth Trust/);
    expect(cells).toHaveTextContent('#12 · Reading buddies');
    expect(cells).toHaveTextContent('Scored');
    expect(cells).toHaveTextContent('Spring 2027');
    expect(cells).toHaveTextContent('Education');
    expect(cells).toHaveTextContent('£12,500.00');
    // 20:30 in UTC is the next morning in Tokyo.
    expect(cells).toHaveTextContent('29 Dec 2026, 05:30');
    expect(cells).toHaveTextContent('Late');
    expect(cells).toHaveTextContent('Amara Okafor');
    expect(cells).toHaveTextContent('7.50');
    expect(screen.getByText('1 application')).toBeInTheDocument();
  });

  it('takes its filters and order from the address, so that a link can be shared', async () => {
    const { latestQuery } = startListApi();
    renderApp(
      '/applications?round=3&state=submitted&reviewer=3&receivedFrom=2026-12-01&sort=amount',
    );
    await row(/Harbour/);

    expect(latestQuery()).toMatchObject({
      round: '3',
      state: 'submitted',
      reviewer: '3',
      receivedFrom: '2026-12-01',
      sort: 'amount',
    });
    expect(screen.getByLabelText('Round')).toHaveDisplayValue('Spring 2027');
    expect(screen.getByLabelText('State')).toHaveDisplayValue('Submitted');
    expect(screen.getByLabelText('Reviewer')).toHaveDisplayValue('Priya Shah');
    expect(screen.getByLabelText('Received from')).toHaveValue('2026-12-01');
    expect(screen.getByRole('columnheader', { name: 'Amount' })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
  });

  it('ignores what makes no sense in the address', async () => {
    const { latestQuery } = startListApi();
    renderApp('/applications?state=lost&round=x&sort=colour');
    await row(/Harbour/);

    expect(latestQuery()).toEqual({ sort: 'received', direction: 'desc' });
  });

  it('says what it filters by, also when the names could not be loaded', async () => {
    const { api } = startListApi();
    api.on('GET /api/applications/filter-options', () =>
      refusal(429, 'Too many requests. Wait a moment.'),
    );
    renderApp('/applications?round=3');

    expect(await row(/Harbour Youth Trust/)).toBeInTheDocument();
    expect(screen.getByLabelText('Round')).toHaveDisplayValue('Round 3');
    expect(screen.getByLabelText('Reviewer')).toHaveDisplayValue('All reviewers');
  });

  it('puts a new filter in the address and starts at the first page', async () => {
    const { latestQuery } = startListApi();
    const { user, currentPath } = renderApp('/applications?sort=score&cursor=page-2');
    await row(/Harbour/);

    await user.selectOptions(screen.getByLabelText('Programme'), 'Health');

    expect(currentPath()).toBe('/applications?sort=score&programme=health');
    await waitFor(() => expect(latestQuery()).not.toHaveProperty('cursor'));
    expect(latestQuery()).toHaveProperty('programme', 'health');
  });

  it('shows what one reviewer has reviewed or took a place on', async () => {
    const { latestQuery } = startListApi();
    const { user, currentPath } = renderApp('/applications');
    await row(/Harbour/);

    await user.selectOptions(
      screen.getByLabelText('Reviewer'),
      await screen.findByRole('option', { name: 'Priya Shah' }),
    );
    expect(currentPath()).toBe('/applications?reviewer=3');
    await waitFor(() => expect(latestQuery()).toHaveProperty('reviewer', '3'));

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(currentPath()).toBe('/applications');
  });

  it('sorts by a column', async () => {
    startListApi();
    const { user, currentPath } = renderApp('/applications');
    await row(/Harbour/);

    await user.click(screen.getByRole('button', { name: 'Score' }));

    expect(currentPath()).toBe('/applications?sort=score');
  });

  it('goes to the next page and back again', async () => {
    const { api } = startListApi();
    api.on('GET /api/applications', (_body, query) =>
      query.get('cursor') === 'page-2'
        ? ok(aList([anApplication({ id: 2, applicantName: 'Second Trust' })], { count: 2 }))
        : ok(
            aList([anApplication({ applicantName: 'First Trust' })], {
              nextCursor: 'page-2',
              count: 2,
            }),
          ),
    );
    const { user, currentPath } = renderApp('/applications?state=submitted');
    await row(/First Trust/);
    expect(screen.getByRole('button', { name: 'Previous' })).toHaveAttribute('aria-disabled');

    await user.click(screen.getByRole('button', { name: 'Next' }));
    await row(/Second Trust/);
    expect(currentPath()).toBe('/applications?state=submitted&cursor=page-2');
    expect(screen.getByRole('button', { name: 'Next' })).toHaveAttribute('aria-disabled');

    await user.click(screen.getByRole('button', { name: 'Previous' }));
    await row(/First Trust/);
    expect(currentPath()).toBe('/applications?state=submitted');
  });

  it('says so when no application matches, and shows all of them again', async () => {
    startListApi(aList([]));
    const { user, currentPath } = renderApp('/applications?state=declined');

    expect(await screen.findByText('No applications match these filters.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all applications' }));

    expect(currentPath()).toBe('/applications');
    expect(await screen.findByText(/No applications yet/)).toBeInTheDocument();
  });

  it('explains a period that ends before it starts', async () => {
    startListApi();
    renderApp('/applications?receivedFrom=2026-12-20&receivedTo=2026-12-01');

    expect(await screen.findByLabelText('Received to')).toHaveAccessibleDescription(
      'Choose a day after the first one',
    );
  });

  it('says when a PDF is still being read, and then shows its values by itself', async () => {
    let isRead = false;
    const receivedAt = new Date().toISOString();
    const { api } = startListApi();
    api.on('GET /api/applications', () =>
      ok(aList([isRead ? anApplication() : anUnreadApplication({ receivedAt })])),
    );
    renderApp('/applications');

    expect(await row(/New application/)).toHaveTextContent('Reading PDF');
    isRead = true;

    expect(await row(/Harbour Youth Trust/)).not.toHaveTextContent('Reading PDF');
  });

  it('opens an application on top of the list, and keeps the filters when it closes', async () => {
    const { api } = startListApi();
    api.on('GET /api/applications/12', () => ok(anApplication()));
    const { user, currentPath } = renderApp('/applications?state=submitted');

    await user.click(await screen.findByRole('link', { name: /Harbour Youth Trust/ }));
    await screen.findByRole('dialog', { name: 'Reading buddies' });
    expect(currentPath()).toBe('/applications/12?state=submitted');

    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(currentPath()).toBe('/applications?state=submitted');
    expect(screen.getByRole('link', { name: /Harbour Youth Trust/ })).toHaveFocus();
  });
});

describe('Who sees applications', () => {
  it('shows the latest ones on the dashboard, each with a link to it', async () => {
    const { latestQuery } = startListApi();
    renderApp('/');

    const link = await screen.findByRole('link', { name: /Harbour Youth Trust/ });
    expect(link).toHaveAttribute('href', '/applications/12');
    expect(latestQuery()).toEqual({ limit: '5' });
  });

  it('offers and shows nothing without the permissions for it', async () => {
    const api = startFakeApi(reviewer);
    renderApp('/applications/12');

    expect(
      await screen.findByRole('heading', { name: "You can't open this page" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Upload application' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Applications' })).not.toBeInTheDocument();
    expect(api.received('GET /api/applications/12')).toEqual([]);
  });
});
