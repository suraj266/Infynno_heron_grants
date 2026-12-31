import type { ToReviewList } from '@heron/shared';
import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { anApplication } from './support/applications';
import { ok, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { admin, officer, reviewer } from './support/users';

describe('Home', () => {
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

  it('links to the pages this person may open, with what they can do there', async () => {
    startFakeApi(officer);
    renderApp('/');

    expect(
      await screen.findByRole('link', { name: /^Profile Change your timezone/ }),
    ).toHaveAttribute('href', '/profile');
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
    expect(screen.getByRole('link', { name: /^History Look up who/ })).toHaveAttribute(
      'href',
      '/history',
    );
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
