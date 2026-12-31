import type { ApplicationNumbers, Round, ToReviewList } from '@heron/shared';
import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { axisTop } from '../src/components/axisTop';
import { anApplication } from './support/applications';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { admin, officer, reviewer } from './support/users';

const numbers: ApplicationNumbers = {
  byState: {
    submitted: 4,
    eligibility: 2,
    in_review: 3,
    scored: 1,
    awarded: 1_000,
    declined: 500,
    disbursed: 500,
  },
  byProgramme: { education: 7, health: 5, environment: 0, arts_culture: 1, community: 0, other: 0 },
  receivedByMonth: [
    { month: '2026-11', count: 9 },
    { month: '2026-12', count: 1_234 },
  ],
};

const round: Round = {
  id: 1,
  name: 'Spring fund',
  currency: 'GBP',
  budgetMinor: 5_000_000,
  awardedMinor: 1_250_000,
  closesOn: '2027-02-28',
  closesTime: '17:00',
  closesAt: '2027-02-28T17:00:00.000Z',
  isClosed: false,
  version: 1,
};

/** The number and the note of a tile, by its label. */
async function findTile(label: string) {
  const term = await screen.findByText(label, { selector: 'dt, dt *' });
  return term.closest('dt')?.parentElement;
}

describe('the numbers on the dashboard', () => {
  it('say how many applications there are and what is still to do', async () => {
    startFakeApi(officer).on('GET /api/dashboard/applications', () => ok(numbers));
    renderApp('/');

    expect(await findTile('Received')).toHaveTextContent('Received2,0101,234 this month');
    expect(await findTile('Not decided yet')).toHaveTextContent('101 ready for a decision');
    expect(await findTile('Awarded')).toHaveTextContent('1,50075% of 2,000 decided');
    expect(screen.queryByText('Time to decide')).not.toBeInTheDocument();
    expect(screen.queryByText('Your reviews')).not.toBeInTheDocument();
  });

  it('lead to the applications behind each bar', async () => {
    startFakeApi(officer).on('GET /api/dashboard/applications', () => ok(numbers));
    renderApp('/');

    const states = await screen.findByRole('region', { name: 'By state' });
    expect(within(states).getAllByRole('link')).toHaveLength(7);
    expect(within(states).getByRole('link', { name: 'In review 3' })).toHaveAttribute(
      'href',
      '/applications?state=in_review',
    );
    const programmes = screen.getByRole('region', { name: 'By programme' });
    expect(within(programmes).getByRole('link', { name: 'Arts and culture 1' })).toHaveAttribute(
      'href',
      '/applications?programme=arts_culture',
    );
  });

  it('have the months of the chart in a table too', async () => {
    startFakeApi(officer).on('GET /api/dashboard/applications', () => ok(numbers));
    renderApp('/');

    const card = await screen.findByRole('region', { name: 'Received by month' });
    const rows = within(card).getAllByRole('row', { hidden: true });
    expect(rows.map(({ textContent }) => textContent)).toEqual([
      'MonthApplications',
      'Nov 20269',
      'Dec 20261,234',
    ]);
  });

  it('show the budgets of open rounds, the next to close first', async () => {
    startFakeApi(officer).on('GET /api/rounds', () =>
      ok([
        round,
        { ...round, id: 2, name: 'Winter fund', closesAt: '2027-01-31T17:00:00.000Z' },
        { ...round, id: 3, name: 'Old fund', isClosed: true },
      ]),
    );
    renderApp('/');

    const card = await screen.findByRole('region', { name: 'Open rounds' });
    const items = await within(card).findAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Winter fund');
    expect(items[1]).toHaveTextContent('Spring fund until 28 Feb 2027');
    expect(items[1]).toHaveTextContent('£12,500.00 of £50,000.00 awarded');
  });

  it('add for an Admin how long decisions take, and their own reviews', async () => {
    const api = startFakeApi(admin);
    api.on('GET /api/reports/decision-time', () => ok({ decided: 4, averageDays: 9.52 }));
    api.on('GET /api/dashboard/reviews', () => ok({ pending: 2, submitted: 11 }));
    renderApp('/');

    expect(await findTile('Time to decide')).toHaveTextContent('9.5 days');
    expect(await findTile('Started')).toHaveTextContent('2');
    expect(await findTile('Submitted')).toHaveTextContent('11');
  });

  it('leave the rest of the page as it is when they cannot be loaded', async () => {
    startFakeApi(officer).on('GET /api/dashboard/applications', () =>
      refusal(400, 'The numbers are not available.'),
    );
    renderApp('/');

    expect(await screen.findByText('The numbers are not available.')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Latest applications' })).toBeInTheDocument();
  });
});

it.each([
  [0, 2],
  [2, 2],
  [3, 4],
  [11, 20],
  [41, 60],
  [1_000, 1_000],
  [150_001, 200_000],
])('ends the axis for %d at the round number %d', (highest, top) => {
  expect(axisTop(highest)).toBe(top);
});

describe('Dashboard', () => {
  beforeEach(() => {
    // Only the date: the timers have to run for the app to work.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T09:05:00Z') });
  });

  it("greets the user by their own clock, and shows the organisation's when it differs", async () => {
    startFakeApi(officer);
    renderApp('/');

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
      'Good evening, Amara Okafor',
    );
    expect(screen.getByText(/It is 18:05 on Wednesday 30 December 2026/)).toBeInTheDocument();
    expect(screen.getByText(/^09:05 on Wednesday 30 December 2026/)).toHaveTextContent(
      'Europe/London',
    );
  });

  it('shows a Reviewer what to review, and nothing about other applications', async () => {
    const api = startFakeApi(reviewer);
    api.on('GET /api/applications/to-review', (_body, query) => {
      expect(query.get('limit')).toBe('5');
      return ok({
        items: [
          { ...anApplication({ state: 'in_review', priority: 'urgent' }), hasPlace: true },
          { ...anApplication({ id: 13, applicantName: 'Second Trust' }), hasPlace: false },
        ].map((application) => ({ ...application, openPlaces: 1 })),
        nextCursor: null,
        total: { count: 2, isExact: true },
      } satisfies ToReviewList);
    });
    renderApp('/');

    const mine = await screen.findByRole('link', { name: /Harbour Youth Trust/ });
    expect(mine).toHaveAttribute('href', '/reviews/12');
    expect(mine).toHaveTextContent('Your review is open');
    expect(mine).toHaveTextContent('Urgent');
    expect(screen.getByRole('link', { name: /Second Trust/ })).not.toHaveTextContent('Your review');
    expect(screen.queryByText('Latest applications')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^History/ })).not.toBeInTheDocument();
    expect(api.received('GET /api/applications')).toEqual([]);
  });

  it('shows an Admin both what to review and what came in last', async () => {
    startFakeApi(admin);
    renderApp('/');

    expect(await screen.findByRole('region', { name: 'To review' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Latest applications' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'History' })).toHaveAttribute('href', '/history');
  });

  it('shows one clock when both are the same', async () => {
    startFakeApi(admin);
    renderApp('/');

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent(
      'Good morning, Tom Whitfield',
    );
    expect(screen.queryByText('Organisation time')).not.toBeInTheDocument();
  });
});
