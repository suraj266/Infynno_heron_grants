import type { ApplicationDetail, Review, ReviewPlan, ToReviewItem } from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { aList, anApplication } from './support/applications';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { admin, officer, reviewer } from './support/users';

const PRIYA = { id: reviewer.id, name: reviewer.name };
const LEWIS = { id: 8, name: 'Lewis Grant' };

const plan: ReviewPlan = {
  required: 2,
  group: 'reviewers',
  people: [],
  openPlaces: 0,
  availablePeople: 3,
  submitted: 0,
  areScoresHidden: false,
};

/** A review that has been given, by Lewis. Each test says what differs. */
function aReview(differences: Partial<Review> = {}): Review {
  return {
    id: 41,
    reviewer: LEWIS,
    status: 'submitted',
    scores: { impact: 8, feasibility: 7, valueForMoney: 5 },
    score: '7.1',
    takenAt: '2026-12-29T09:00:00.000Z',
    submittedAt: '2026-12-29T11:00:00.000Z',
    voided: null,
    ...differences,
  };
}

/** A place that was taken, by Priya, without scores yet. */
const pending = aReview({
  id: 42,
  reviewer: PRIYA,
  status: 'pending',
  scores: null,
  score: null,
  submittedAt: null,
});

function inReview(differences: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return anApplication({
    state: 'in_review',
    priority: 'high',
    reviewPlan: plan,
    actions: [],
    ...differences,
  });
}

/** Opens the reviews of application 12, from the page that this person reaches it by. */
async function openReviews(application: ApplicationDetail, user = reviewer) {
  const api = startFakeApi(user);
  api.on('GET /api/applications/12', () => ok(application));
  const app = renderApp(user === reviewer ? '/reviews/12' : '/applications/12');
  await app.user.click(await screen.findByRole('tab', { name: 'Reviews' }));
  return { api, ...app, reviews: await screen.findByRole('region', { name: 'Reviews' }) };
}

async function choose(user: UserEvent, criterion: string, score: number) {
  const scores = screen.getByRole('radiogroup', { name: criterion });
  await user.click(within(scores).getByRole('radio', { name: String(score) }));
}

async function chooseAll(user: UserEvent) {
  await choose(user, 'Impact', 8);
  await choose(user, 'Feasibility', 7);
  await choose(user, 'Value for money', 5);
}

describe('The reviews of an application', () => {
  it('show how far they are, who gives them and what they say', async () => {
    const { reviews } = await openReviews(
      inReview({
        state: 'scored',
        finalScore: '7.1',
        reviewPlan: { ...plan, group: 'users', people: [LEWIS, PRIYA], submitted: 1 },
        reviews: [aReview(), pending],
      }),
      officer,
    );

    expect(reviews).toHaveTextContent('1 of 2 reviews submitted');
    expect(reviews).toHaveTextContent('Lewis Grant, Priya Shah');
    expect(reviews).toHaveTextContent('Final score7.1');
    const [given, open] = within(reviews).getAllByRole('listitem');
    expect(given).toHaveTextContent('Impact8Feasibility7Value for money5Weighted score7.1');
    expect(open).toHaveTextContent('Pending');
    expect(open).not.toHaveTextContent('Weighted score');
  });

  it('say that those of others are hidden until yours is given', async () => {
    const { reviews } = await openReviews(
      inReview({
        reviewPlan: { ...plan, openPlaces: 1, submitted: 1, areScoresHidden: true },
        reviews: [],
        actions: ['take_review'],
      }),
    );

    expect(reviews).toHaveTextContent('1 of 2 reviews submitted');
    expect(reviews).toHaveTextContent(/The reviews of others are hidden until you have given/);
  });

  it('only hide the scores from an Admin, who can move reviews', async () => {
    const { reviews } = await openReviews(
      inReview({
        reviewPlan: { ...plan, group: 'admins', submitted: 1, areScoresHidden: true },
        reviews: [aReview({ scores: null, score: null }), { ...pending, reviewer: LEWIS }],
        actions: ['move_review'],
      }),
      admin,
    );

    expect(reviews).toHaveTextContent(/The scores of others are hidden until you have given/);
    expect(within(reviews).getAllByRole('listitem')).toHaveLength(2);
  });

  it('keep the ones that no longer count apart, with the reason', async () => {
    const { reviews } = await openReviews(
      inReview({
        reviews: [
          pending,
          aReview({
            status: 'void',
            voided: { at: '2026-12-30T08:00:00.000Z', reason: 'conflict' },
          }),
        ],
      }),
      officer,
    );

    expect(reviews).toHaveTextContent('0 of 2 reviews submitted');
    const others = within(reviews).getByRole('list', { name: 'Not counted any more' });
    expect(others).toHaveTextContent('Lewis Grant');
    expect(others).toHaveTextContent('Conflict of interest, 30 Dec 2026, 17:00');
  });

  it('warn that too few people can review, and let an Admin add one', async () => {
    const short = inReview({
      reviewPlan: { ...plan, group: 'users', people: [LEWIS], openPlaces: 2, availablePeople: 1 },
      actions: ['add_reviewer'],
    });
    const { api, user, reviews } = await openReviews(short, admin);
    api.on('GET /api/applications/12/reviewers', () =>
      ok({ available: [LEWIS], addable: [PRIYA] }),
    );
    api.on('POST /api/applications/12/reviewers', () =>
      ok(
        inReview({
          reviewPlan: {
            ...plan,
            group: 'users',
            people: [LEWIS, PRIYA],
            openPlaces: 2,
            availablePeople: 2,
          },
          actions: ['add_reviewer'],
        }),
      ),
    );
    expect(reviews).toHaveTextContent('Needs 2 more reviews, but only 1 person can give one.');

    await user.click(within(reviews).getByRole('button', { name: 'Add a person' }));
    await user.selectOptions(await screen.findByLabelText('Person'), PRIYA.name);
    await user.click(screen.getByRole('button', { name: 'Add person' }));

    expect(await screen.findByText('Priya Shah can now review this.')).toBeInTheDocument();
    expect(api.received('POST /api/applications/12/reviewers')).toEqual([{ userId: PRIYA.id }]);
    expect(reviews).not.toHaveTextContent('Needs 2 more reviews');
  });

  it('let an Admin move a pending review to someone else', async () => {
    const { api, user, reviews } = await openReviews(
      inReview({ reviews: [pending], actions: ['move_review'] }),
      admin,
    );
    api.on('GET /api/applications/12/reviewers', () => ok({ available: [LEWIS], addable: [] }));
    api.on('POST /api/reviews/42/move', () =>
      ok(
        inReview({
          reviews: [
            { ...pending, id: 43, reviewer: LEWIS },
            {
              ...pending,
              status: 'void',
              voided: { at: '2026-12-30T08:00:00.000Z', reason: 'moved' },
            },
          ],
          actions: ['move_review'],
        }),
      ),
    );

    await user.click(
      within(reviews).getByRole('button', { name: 'Move to… (review of Priya Shah)' }),
    );
    await user.click(await screen.findByRole('button', { name: 'Move review' }));
    expect(await screen.findByText('Choose a person', { selector: 'p' })).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Move to'), LEWIS.name);
    await user.click(screen.getByRole('button', { name: 'Move review' }));

    expect(await screen.findByText('Review moved to Lewis Grant.')).toBeInTheDocument();
    expect(api.received('POST /api/reviews/42/move')).toEqual([{ reviewerId: LEWIS.id }]);
    expect(reviews).toHaveTextContent('Moved to someone else');
    // The button that was used is gone.
    await waitFor(() => expect(reviews).toHaveFocus());
  });
});

describe('Giving a review', () => {
  const withPlace = inReview({ reviews: [pending], actions: ['submit_review'] });

  it.each([
    { actions: ['take_review'] as const, tab: 'Reviews' },
    { actions: ['submit_review'] as const, tab: 'Reviews' },
    { actions: [], tab: 'Details' },
  ])('opens $tab first when they can do $actions', async ({ actions, tab }) => {
    const api = startFakeApi(reviewer);
    const application = inReview({ reviews: [pending], actions: [...actions] });
    api.on('GET /api/applications/12', () => ok(application));

    renderApp('/reviews/12');

    expect(await screen.findByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
  });

  it('starts by taking a place', async () => {
    const { api, user, reviews } = await openReviews(
      inReview({ reviewPlan: { ...plan, openPlaces: 2 }, actions: ['take_review'] }),
    );
    api.on('POST /api/applications/12/reviews', () => ok(withPlace));

    await user.click(within(reviews).getByRole('button', { name: 'Take a review place' }));

    expect(await screen.findByRole('region', { name: 'Your review' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Take a review place' })).not.toBeInTheDocument();
    expect(reviews).toHaveFocus();
  });

  it('shows the place instead of an error when only the answer got lost', async () => {
    const { api, user, reviews } = await openReviews(
      inReview({ reviewPlan: { ...plan, openPlaces: 2 }, actions: ['take_review'] }),
    );
    api.on('POST /api/applications/12/reviews', () => refusal(503, 'Try again in a moment.'));
    api.on('GET /api/applications/12', () => ok(withPlace));

    await user.click(within(reviews).getByRole('button', { name: 'Take a review place' }));

    expect(await screen.findByRole('region', { name: 'Your review' })).toBeInTheDocument();
    expect(screen.queryByText('Try again in a moment.')).not.toBeInTheDocument();
  });

  it('works out the weighted score, and asks before it is final', async () => {
    const { api, user, reviews } = await openReviews(withPlace);
    api.on('PUT /api/reviews/42', () =>
      ok(
        inReview({
          reviewPlan: { ...plan, submitted: 1 },
          reviews: [aReview({ id: 42, reviewer: PRIYA })],
        }),
      ),
    );

    await chooseAll(user);
    expect(screen.getByText(/^Weighted score:/)).toHaveTextContent('Weighted score: 7.1');
    await user.click(screen.getByRole('button', { name: 'Submit review' }));

    const question = await screen.findByRole('dialog', { name: 'Submit your review?' });
    expect(question).toHaveTextContent("Once submitted, a review can't be changed.");
    expect(api.received('PUT /api/reviews/42')).toEqual([]);
    await user.click(within(question).getByRole('button', { name: 'Submit review' }));

    expect(await screen.findByText('Review submitted.')).toBeInTheDocument();
    expect(api.received('PUT /api/reviews/42')).toEqual([
      { impact: 8, feasibility: 7, valueForMoney: 5 },
    ]);
    expect(reviews).toHaveTextContent('1 of 2 reviews submitted');
    expect(screen.queryByRole('region', { name: 'Your review' })).not.toBeInTheDocument();
  });

  it('points at a score that is missing instead of asking', async () => {
    const { user } = await openReviews(withPlace);

    await choose(user, 'Impact', 0);
    await user.click(screen.getByRole('button', { name: 'Submit review' }));

    const feasibility = screen.getByRole('radiogroup', { name: 'Feasibility' });
    expect(feasibility).toHaveAccessibleDescription(/Choose a whole number from 0 to 10/);
    expect(feasibility).toHaveFocus();
    expect(screen.getByRole('radiogroup', { name: 'Impact' })).toBeValid();
    expect(screen.queryByRole('dialog', { name: 'Submit your review?' })).not.toBeInTheDocument();
  });

  it('keeps the scores when the API refuses them', async () => {
    const { api, user } = await openReviews(withPlace);
    api.on('PUT /api/reviews/42', () => refusal(503, 'The database is busy. Try again.'));

    await chooseAll(user);
    await user.click(screen.getByRole('button', { name: 'Submit review' }));
    const question = await screen.findByRole('dialog', { name: 'Submit your review?' });
    await user.click(within(question).getByRole('button', { name: 'Submit review' }));

    expect(await screen.findByText('The database is busy. Try again.')).toBeInTheDocument();
    const impact = screen.getByRole('radiogroup', { name: 'Impact' });
    expect(within(impact).getByRole('radio', { name: '8' })).toBeChecked();
  });

  it('keeps chosen scores behind another tab, and asks before they are lost', async () => {
    const { user } = await openReviews(withPlace);
    await choose(user, 'Impact', 8);

    await user.click(screen.getByRole('tab', { name: 'Details' }));
    await user.click(screen.getByRole('tab', { name: 'Reviews' }));
    const impact = screen.getByRole('radiogroup', { name: 'Impact' });
    expect(within(impact).getByRole('radio', { name: '8' })).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(await screen.findByRole('dialog', { name: /Discard/ })).toBeInTheDocument();
  });

  it('keeps saying that the last place is gone to someone who still sees the reviews', async () => {
    const { api, user, reviews } = await openReviews(
      inReview({
        reviewPlan: { ...plan, group: 'admins', openPlaces: 1 },
        actions: ['take_review'],
      }),
      admin,
    );
    api.on('POST /api/applications/12/reviews', () =>
      refusal(409, 'Someone else took the last review place.', { code: 'no_place_left' }),
    );
    api.on('GET /api/applications/12', () => ok(inReview()));

    const button = within(reviews).getByRole('button', { name: 'Take a review place' });
    await user.click(button);

    await waitFor(() => expect(button).not.toBeInTheDocument());
    expect(within(reviews).getByRole('alert')).toHaveTextContent(
      'Someone else took the last review place.',
    );
  });

  it('says so in a friendly way when others took the last place', async () => {
    const { api, user, reviews } = await openReviews(
      inReview({ reviewPlan: { ...plan, openPlaces: 1 }, actions: ['take_review'] }),
    );
    api.on('POST /api/applications/12/reviews', () =>
      refusal(409, 'Someone else took the last review place.', { code: 'no_place_left' }),
    );
    api.on('GET /api/applications/12', () => refusal(404, 'There is no such application.'));

    await user.click(within(reviews).getByRole('button', { name: 'Take a review place' }));

    expect(await screen.findByText(/You can't open this application any more/)).toHaveTextContent(
      'Others may have taken its last review place',
    );
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
  });
});

describe('The page with reviews', () => {
  function toReview(differences: Partial<ToReviewItem> = {}): ToReviewItem {
    return { ...inReview(), hasPlace: false, openPlaces: 2, ...differences };
  }

  it('leads a Reviewer to an application and back', async () => {
    const api = startFakeApi(reviewer);
    api.on('GET /api/applications/to-review', () =>
      ok(
        aList([
          toReview({ hasPlace: true, openPlaces: 0 }),
          toReview({ id: 13, projectTitle: 'Warm rooms' }),
        ]),
      ),
    );
    api.on('GET /api/applications/12', () => ok(inReview()));
    const { user, currentPath } = renderApp('/');

    await user.click(await screen.findByRole('link', { name: 'Reviews' }));
    const [, first, second] = await screen.findAllByRole('row');
    expect(first).toHaveTextContent('High');
    expect(first).toHaveTextContent('£12,500.00');
    expect(first).toHaveTextContent('Your review is open');
    expect(second).toHaveTextContent('2 places open');
    await user.click(screen.getByRole('link', { name: /Reading buddies/ }));

    await screen.findByRole('dialog', { name: 'Reading buddies' });
    expect(currentPath()).toBe('/reviews/12');
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(currentPath()).toBe('/reviews');
  });

  it('shows the next page, and keeps it behind an open application', async () => {
    const api = startFakeApi(reviewer);
    api.on('GET /api/applications/to-review', (_body, query) =>
      query.get('cursor') === 'abc'
        ? ok(aList([toReview({ projectTitle: 'Warm rooms' })], { count: 21 }))
        : ok(aList([toReview()], { nextCursor: 'abc', count: 21 })),
    );
    api.on('GET /api/applications/12', () => ok(inReview({ projectTitle: 'Warm rooms' })));
    const { user } = renderApp('/reviews');

    await user.click(await screen.findByRole('button', { name: /Next/ }));
    await user.click(await screen.findByRole('link', { name: /Warm rooms/ }));
    await screen.findByRole('dialog', { name: 'Warm rooms' });
    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(screen.getByRole('link', { name: /Warm rooms/ })).toBeInTheDocument();
  });

  it('also has the applications whose review someone took', async () => {
    const api = startFakeApi(reviewer);
    let filter: string | null = null;
    api.on('GET /api/applications', (_body, query) => {
      filter = query.get('reviewer');
      return ok(aList([anApplication({ state: 'scored', finalScore: '7.15' })]));
    });
    api.on('GET /api/applications/12', () => ok(anApplication({ state: 'scored' })));
    const { user, currentPath } = renderApp('/reviews');

    await user.click(await screen.findByRole('link', { name: 'Your reviews' }));
    const [, taken] = await screen.findAllByRole('row');
    expect(filter).toBe(String(reviewer.id));
    expect(taken).toHaveTextContent('Scored');
    expect(taken).toHaveTextContent('7.15');

    // The drawer opens on top of the same view, and closing it leads back there.
    await user.click(screen.getByRole('link', { name: /Reading buddies/ }));
    await user.click(await screen.findByRole('button', { name: 'Close' }));
    expect(currentPath()).toBe('/reviews?view=taken');
    expect(screen.getByRole('link', { name: 'Your reviews' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('leads back from a later page that has become empty', async () => {
    startFakeApi(reviewer);
    const { user, currentPath } = renderApp('/reviews?view=taken&cursor=abc');

    expect(await screen.findByText(/nothing on this page any more/)).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Go to the first page' }));

    expect(currentPath()).toBe('/reviews?view=taken');
    expect(await screen.findByText(/You haven't taken a review yet/)).toBeInTheDocument();
  });

  it('says when there is nothing to review', async () => {
    startFakeApi(reviewer);
    renderApp('/reviews');

    expect(await screen.findByText(/Nothing needs a review from you now/)).toBeInTheDocument();
  });
});
