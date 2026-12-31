import type {
  BudgetReport,
  DecisionTimeReport,
  PendingReviewsReport,
  RankedApplication,
  Ranking,
} from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { anApplication, springRound, winterRound } from './support/applications';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { admin, officer } from './support/users';

const readingBuddies: RankedApplication = {
  rank: 1,
  id: 12,
  applicantName: 'Harbour Youth Trust',
  projectTitle: 'Reading buddies',
  programme: 'education',
  state: 'awarded',
  finalScore: '8.50',
  reviews: 3,
  amountRequestedMinor: 1_250_000,
  awardedMinor: 1_000_000,
};

function aRanking(differences: Partial<Ranking> = {}): Ranking {
  return {
    items: [readingBuddies, { ...readingBuddies, id: 13, applicantName: 'Second Trust' }],
    nextCursor: null,
    round: { id: springRound.id, name: springRound.name, currency: 'GBP' },
    total: 2,
    leftOut: 0,
    ...differences,
  };
}

/** An API with two rounds and a ranking, which remembers what was asked for. */
function startReportsApi(ranking = aRanking()) {
  const queries: Record<string, string>[] = [];
  const api = startFakeApi(admin);
  api.on('GET /api/rounds', () => ok([springRound, winterRound]));
  api.on('GET /api/reports/ranking', (_body, query) => {
    queries.push(Object.fromEntries(query));
    return ok(ranking);
  });
  return { api, latestQuery: () => queries.at(-1) };
}

const row = async (name: RegExp) =>
  within(await screen.findByRole('table', { name: 'Ranking' })).findByRole('row', { name });

describe('The ranking', () => {
  it('shows the applications of the chosen round with their ranks', async () => {
    const { api, latestQuery } = startReportsApi();
    const { user, currentPath } = renderApp('/reports');
    expect(await screen.findByText(/Choose a round to see its applications/)).toBeInTheDocument();
    expect(api.received('GET /api/reports/ranking')).toEqual([]);

    await user.selectOptions(screen.getByLabelText('Round'), 'Spring 2027');

    const best = await row(/Harbour Youth Trust/);
    expect(best).toHaveTextContent(/^1Harbour Youth Trust#12 · Reading buddies/);
    expect(best).toHaveTextContent('8.50');
    expect(best).toHaveTextContent('£12,500.00');
    expect(best).toHaveTextContent('£10,000.00');
    expect(await row(/Second Trust/)).toHaveTextContent(/^1Second Trust/);
    expect(currentPath()).toBe('/reports?round=3');
    expect(latestQuery()).toEqual({ round: '3' });
    expect(screen.queryByText(/left out/)).not.toBeInTheDocument();
  });

  it('says when applications are left out because of a conflict of interest', async () => {
    startReportsApi(aRanking({ total: 4, leftOut: 2 }));
    renderApp('/reports?round=3');

    expect(await screen.findByText(/^2 applications are left out/)).toBeInTheDocument();
    expect(screen.getByText('4 applications')).toBeInTheDocument();
  });

  it('opens an application on top, and keeps the choices when it closes', async () => {
    const { api } = startReportsApi();
    api.on('GET /api/applications/12', () => ok(anApplication()));
    const { user, currentPath } = renderApp('/reports?round=3&from=2026-12-01');

    await user.click(await screen.findByRole('link', { name: /Harbour Youth Trust/ }));
    await screen.findByRole('dialog', { name: 'Reading buddies' });
    expect(currentPath()).toBe('/reports/12?round=3&from=2026-12-01');

    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(currentPath()).toBe('/reports?round=3&from=2026-12-01');
  });

  it('starts at the first page again when the period changes', async () => {
    const { latestQuery } = startReportsApi(aRanking({ nextCursor: 'page-3' }));
    const { user, currentPath } = renderApp('/reports?round=3&cursor=page-2');
    await row(/Harbour/);
    expect(latestQuery()).toEqual({ round: '3', cursor: 'page-2' });

    await user.type(screen.getByLabelText('From'), '2026-12-01');

    expect(currentPath()).toBe('/reports?round=3&from=2026-12-01');
    await waitFor(() => expect(latestQuery()).toEqual({ round: '3', from: '2026-12-01' }));
  });

  it('treats a round that does not exist as not chosen', async () => {
    const { api } = startReportsApi();
    renderApp('/reports?round=99');

    expect(await screen.findByText(/Choose a round to see/)).toBeInTheDocument();
    expect(screen.getByLabelText('Round')).toHaveDisplayValue('Choose a round');
    expect(api.received('GET /api/reports/ranking')).toEqual([]);
  });
});

describe('The other reports', () => {
  it('compares awards and payments with each budget, and keeps the period', async () => {
    const { api } = startReportsApi();
    const periods: unknown[] = [];
    api.on('GET /api/reports/budget', (_body, query) => {
      periods.push(Object.fromEntries(query));
      return ok([
        {
          round: { id: 3, name: 'Spring 2027', currency: 'GBP' },
          budgetMinor: 25_000_000,
          awardedMinor: 5_000_000,
          disbursedMinor: 1_000_000,
          programmes: [{ programme: 'health', awardedMinor: 5_000_000, disbursedMinor: 1_000_000 }],
        },
      ] satisfies BudgetReport);
    });
    const { user, currentPath } = renderApp('/reports?round=3&from=2026-12-01');
    await row(/Harbour/);

    await user.click(screen.getByRole('link', { name: 'Budget use' }));

    const spring = await screen.findByRole('region', { name: 'Spring 2027' });
    expect(spring).toHaveTextContent('£50,000.00 of £250,000.00 awarded');
    expect(spring).toHaveTextContent('£10,000.00 of £250,000.00 paid');
    expect(within(spring).getByRole('listitem')).toHaveTextContent(
      'Health£50,000.00 awarded, £10,000.00 paid',
    );
    expect(currentPath()).toBe('/reports?view=budget&round=3&from=2026-12-01');
    expect(periods).toEqual([{ from: '2026-12-01' }]);
  });

  it('shows how long decisions take, and who has reviews to give', async () => {
    const { api } = startReportsApi();
    api.on('GET /api/reports/decision-time', () =>
      ok({ decided: 1_204, averageDays: 20.488 } satisfies DecisionTimeReport),
    );
    api.on('GET /api/reports/pending-reviews', () =>
      ok([
        { reviewer: { id: 3, name: 'Priya Shah' }, pending: 4 },
        { reviewer: { id: 4, name: 'Ben Adeyemi' }, pending: 1 },
      ] satisfies PendingReviewsReport),
    );
    renderApp('/reports?view=workload');

    const time = await screen.findByRole('region', { name: 'Time to decide' });
    expect(await within(time).findByText('20.5 days')).toBeInTheDocument();
    expect(time).toHaveTextContent('1,204 applications were decided');
    const workload = screen.getByRole('region', { name: 'Pending reviews' });
    const reviewers = await within(workload).findAllByRole('listitem');
    expect(reviewers.map(({ textContent }) => textContent)).toEqual([
      expect.stringContaining('Priya Shah4 pending'),
      expect.stringContaining('Ben Adeyemi1 pending'),
    ]);
  });

  it('shows one of them when the other could not be loaded', async () => {
    const { api } = startReportsApi();
    api.on('GET /api/reports/decision-time', () => refusal(429, 'Too many requests.'));
    api.on('GET /api/reports/pending-reviews', () => ok([]));
    const { user } = renderApp('/reports?view=workload');

    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests.');
    expect(screen.getByText('There are no pending reviews.')).toBeInTheDocument();

    api.on('GET /api/reports/decision-time', () => ok({ decided: 0, averageDays: null }));
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('There are no decisions to measure.')).toBeInTheDocument();
  });
});

it('keeps reports from people who may not see them', async () => {
  startFakeApi(officer);
  renderApp('/reports');

  expect(await screen.findByRole('heading', { name: "You can't open this page" })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Reports' })).not.toBeInTheDocument();
});
