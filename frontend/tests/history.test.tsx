import type { ApplicationHistory, CurrentUser, HistoryEntry, HistoryPage } from '@heron/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { createQueryClient } from '../src/api/queryClient';
import { HistoryTab } from '../src/features/applications/HistoryTab';
import { CurrentUserContext } from '../src/features/auth/currentUser';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { admin, officer, reviewer } from './support/users';

const tom: HistoryEntry['actor'] = { type: 'user', name: 'Tom Whitfield' };
const application = { id: 12, name: 'Reading buddies' };

/** A changed amount of an application. Each test says what differs. */
function anEntry(differences: Partial<HistoryEntry> = {}): HistoryEntry {
  return {
    id: 1,
    at: '2026-12-28T20:30:00.000Z',
    action: 'application.updated',
    actor: tom,
    subject: { type: 'application', ...application },
    application,
    currency: 'GBP',
    changes: { amountRequestedMinor: { from: 1_000_000, to: 1_250_000 } },
    ...differences,
  };
}

/** The history page with these entries, which remembers what was asked for. */
function openHistory(
  entries: HistoryEntry[],
  { path = '/history', nextCursor = null }: { path?: string; nextCursor?: string | null } = {},
) {
  const queries: Record<string, string>[] = [];
  const api = startFakeApi(admin);
  api.on('GET /api/audit', (_body, query) => {
    queries.push(Object.fromEntries(query));
    return ok({ items: entries, nextCursor } satisfies HistoryPage);
  });
  return { api, latestQuery: () => queries.at(-1), ...renderApp(path) };
}

/** The tab by itself, as the drawer of application 12 shows it. */
function openTab(user: CurrentUser, answer: () => Response) {
  const api = startFakeApi(user);
  api.on('GET /api/applications/12/history', answer);
  const router = createMemoryRouter([{ path: '/', element: <HistoryTab applicationId={12} /> }]);
  render(
    <QueryClientProvider client={createQueryClient()}>
      <CurrentUserContext value={user}>
        <RouterProvider router={router} />
      </CurrentUserContext>
    </QueryClientProvider>,
  );
  return api;
}

function historyOf(entries: HistoryEntry[], leftOut: ApplicationHistory['leftOut'] = 'nothing') {
  return () => ok({ entries, leftOut } satisfies ApplicationHistory);
}

/** The entry with this text. The navigation has list items too, and is there earlier. */
const entry = (text: RegExp) =>
  waitFor(() => {
    const items = screen.getAllByRole('listitem');
    const found = items.find((item) => text.test(item.textContent));
    if (!found) throw new Error(`No entry has ${text}`);
    return found;
  });

describe('The history page', () => {
  it('says who changed what in which record, by the clock of the user', async () => {
    openHistory([anEntry()]);

    const amount = await entry(/corrected the application/);
    expect(amount).toHaveTextContent('Tom Whitfield corrected the application');
    expect(amount).toHaveTextContent('28 Dec 2026, 20:30');
    expect(amount).toHaveTextContent(/Amount requested ?£10,000.00 changed to £12,500.00/);
    expect(within(amount).getByRole('link', { name: 'Reading buddies' })).toHaveAttribute(
      'href',
      '/applications/12',
    );
  });

  it('names records and everything from a list the way the other pages do', async () => {
    openHistory([
      anEntry({
        id: 1,
        action: 'application.status_changed',
        changes: {
          state: { from: 'eligibility', to: 'in_review' },
          rule: { from: null, to: 'Default rule' },
          reviewGroup: { from: null, to: 'reviewers' },
          priority: { from: null, to: 'urgent' },
        },
      }),
      anEntry({
        id: 2,
        action: 'review.moved',
        subject: { type: 'review', id: 8, name: 'Ben Adeyemi' },
        changes: {
          reviewerId: { from: { id: 3, name: 'Priya Shah' }, to: { id: 4, name: 'Ben' } },
        },
      }),
      anEntry({
        id: 3,
        action: 'round.updated',
        subject: { type: 'round', id: 3, name: 'Spring 2027' },
        application: null,
        changes: { closesOn: { from: '2027-01-31', to: '2027-02-05' } },
      }),
    ]);

    const move = await entry(/sent the application to review/);
    expect(move).toHaveTextContent(/State ?Eligibility changed to In review/);
    // What had no value before only has a new one.
    expect(move).toHaveTextContent(/Rule ?Default rule/);
    expect(move).toHaveTextContent(/Who can review ?All Reviewers/);
    expect(move).toHaveTextContent(/Priority ?Urgent/);
    expect(await entry(/moved a review/)).toHaveTextContent(/Reviewer ?Priya Shah changed to Ben/);
    const round = await entry(/changed a round/);
    expect(round).toHaveTextContent('Spring 2027');
    expect(round).toHaveTextContent(/Closing date ?31 Jan 2027 changed to 5 Feb 2027/);
  });

  it('shows a field it does not know as it was stored', async () => {
    openHistory([anEntry({ changes: { secondContact: { from: null, to: ['Ada', 'Ben'] } } })]);

    expect(await entry(/corrected/)).toHaveTextContent(/Second contact ?\["Ada","Ben"\]/);
  });

  it('filters by a kind of record, and pages through it', async () => {
    const { user, currentPath, latestQuery } = openHistory([anEntry()], {
      path: '/history?cursor=page-3',
      nextCursor: 'page-4',
    });
    await entry(/corrected/);

    await user.selectOptions(screen.getByLabelText('Kind of record'), 'Review rules');
    expect(currentPath()).toBe('/history?entityType=rule');
    expect(latestQuery()).toEqual({ entityType: 'rule', limit: '25' });

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(currentPath()).toBe('/history?entityType=rule&cursor=page-4');
    await user.click(screen.getByRole('button', { name: 'Previous' }));
    expect(currentPath()).toBe('/history?entityType=rule');
  });

  it('is only for people who may read the history', async () => {
    const api = startFakeApi(officer);
    renderApp('/history');

    expect(
      await screen.findByRole('heading', { name: "You can't open this page" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'History' })).not.toBeInTheDocument();
    expect(api.received('GET /api/audit')).toEqual([]);
  });
});

describe('The history of one application', () => {
  it('says when reviews are left out', async () => {
    openTab(admin, historyOf([anEntry()], 'reviews'));

    expect(
      await screen.findByText('Reviews are left out until you have given yours.'),
    ).toBeInTheDocument();
    // They are all about this application, so it isn't named in each.
    expect(screen.queryByRole('link', { name: 'Reading buddies' })).not.toBeInTheDocument();
  });

  it('shows the moves without a name to people who only see those', async () => {
    const award = anEntry({
      action: 'application.status_changed',
      actor: null,
      changes: { state: { from: 'scored', to: 'awarded' } },
    });
    openTab(reviewer, historyOf([award], 'details'));

    expect(await screen.findByText('Awarded the grant')).toBeInTheDocument();
    expect(screen.getByText(/Admins can see every change/)).toBeInTheDocument();
  });

  it('tells the app and API keys apart from people', async () => {
    const reading = anEntry({
      id: 1,
      action: 'application.read',
      actor: { type: 'system', name: null },
    });
    const payment = anEntry({
      id: 2,
      action: 'application.status_changed',
      actor: { type: 'api_key', name: 'Finance system' },
      changes: {
        state: { from: 'awarded', to: 'disbursed' },
        paymentReference: { from: null, to: 'PAY-1042' },
      },
    });
    openTab(admin, historyOf([reading, payment]));

    expect(await entry(/read the PDF/)).toHaveTextContent('Heron Grants read the PDF');
    const paid = await entry(/recorded the payment/);
    expect(paid).toHaveTextContent('Finance system (API key) recorded the payment');
    expect(paid).toHaveTextContent(/Payment reference ?PAY-1042/);
  });

  it('can be loaded again when that failed', async () => {
    const api = openTab(admin, () => refusal(409, 'The history is being moved.'));
    expect(await screen.findByRole('alert')).toHaveTextContent('The history is being moved.');

    api.on('GET /api/applications/12/history', historyOf([anEntry()]));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await entry(/corrected the application/)).toBeInTheDocument();
  });
});
