import type { ApplicationDetail, DecidingRule, PayeeBankAccount, ReviewPlan } from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { anApplication, springRound } from './support/applications';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { admin, officer } from './support/users';

const AMARA = { id: officer.id, name: officer.name };
const HARBOUR = { id: 7, name: 'Harbour Youth Trust Ltd', type: 'charity' } as const;
const STALE = 'Someone else has changed this since you opened it. Reload to see their changes.';
const IBAN = 'GB29NWBK60161331926819';

const reviewPlan: ReviewPlan = {
  required: 2,
  group: 'reviewers',
  people: [],
  openPlaces: 2,
  availablePeople: 5,
  submitted: 0,
  areScoresHidden: false,
};

/** An application that is ready for review. */
function anEligibleApplication(differences: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return anApplication({
    state: 'eligibility',
    assignedOfficer: AMARA,
    applicant: HARBOUR,
    version: 4,
    actions: ['edit', 'send_to_review', 'decline'],
    ...differences,
  });
}

/** An application that waits for an Admin's decision. */
function aScoredApplication(differences: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return anEligibleApplication({
    state: 'scored',
    finalScore: '7.50',
    sentToReview: { at: '2026-12-29T09:00:00.000Z', by: AMARA },
    reviewPlan: { ...reviewPlan, openPlaces: 0, submitted: 2 },
    version: 8,
    actions: ['award', 'decline'],
    ...differences,
  });
}

/** An application whose grant has to be paid. */
function anAwardedApplication(differences: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return aScoredApplication({
    state: 'awarded',
    decision: { at: '2026-12-30T10:00:00.000Z', awardedMinor: 1_200_000, declineReason: null },
    version: 9,
    actions: ['record_payment'],
    ...differences,
  });
}

/** Opens application 12 at its own address. */
function open(application: ApplicationDetail, user = admin) {
  const api = startFakeApi(user);
  api.on('GET /api/rounds', () => ok([{ ...springRound, awardedMinor: 23_000_000 }]));
  api.on('GET /api/applications/12', () => ok(application));
  return { api, ...renderApp('/applications/12') };
}

/** What is said about one thing, such as "Awarded". */
async function factAbout(label: string) {
  const term = await screen.findByText(label, { selector: 'dt' });
  return term.parentElement;
}

describe('Before an application can go to review', () => {
  it('lists what is missing, and leads to the field for it', async () => {
    const { user } = open(
      anEligibleApplication({
        applicant: null,
        programme: null,
        beforeReview: ['link_applicant', 'choose_programme'],
        actions: ['edit', 'decline'],
      }),
      officer,
    );

    const card = await screen.findByRole('region', { name: 'Before it can go to review' });
    expect(within(card).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Send to review' })).not.toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Choose programme' }));

    const drawer = screen.getByRole('dialog', { name: 'Reading buddies' });
    expect(within(drawer).getByLabelText('Programme')).toHaveFocus();
  });

  it('lets an Admin accept a late application, but only with a reason', async () => {
    const late = anEligibleApplication({
      isLate: true,
      beforeReview: ['accept_late'],
      actions: ['edit', 'accept_late', 'assign', 'decline'],
    });
    const { api, user } = open(late);
    api.on('POST /api/applications/12/accept-late', () =>
      ok(
        anEligibleApplication({
          isLate: true,
          lateAccepted: { at: '2026-12-30T10:00:00.000Z', reason: 'Our own site was down.' },
          actions: ['edit', 'send_to_review', 'assign', 'decline'],
        }),
      ),
    );

    await user.click(await screen.findByRole('button', { name: 'Accept…' }));
    const dialog = screen.getByRole('dialog', { name: 'Accept late application' });
    await user.click(within(dialog).getByRole('button', { name: 'Accept' }));
    const reason = within(dialog).getByLabelText('Reason');
    expect(reason).toHaveAccessibleDescription(/Enter a reason/);
    expect(reason).toHaveFocus();
    await user.type(reason, 'Our own site was down.');
    await user.click(within(dialog).getByRole('button', { name: 'Accept' }));

    expect(await screen.findByRole('button', { name: 'Send to review' })).toBeInTheDocument();
    expect(await factAbout('Accepted late')).toHaveTextContent('Our own site was down.');
    expect(dialog).not.toBeInTheDocument();
    expect(screen.queryByText('Before it can go to review')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Details' })).toHaveFocus();
    expect(api.received('POST /api/applications/12/accept-late')).toEqual([
      { version: 4, reason: 'Our own site was down.' },
    ]);
  });

  it('keeps the reason when someone else accepts it at the same moment', async () => {
    const late = anEligibleApplication({
      isLate: true,
      beforeReview: ['accept_late'],
      actions: ['accept_late'],
    });
    const { api, user } = open(late);
    api.on('POST /api/applications/12/accept-late', () =>
      refusal(409, STALE, { code: 'stale_version' }),
    );
    await user.click(await screen.findByRole('button', { name: 'Accept…' }));
    const dialog = screen.getByRole('dialog', { name: 'Accept late application' });
    await user.type(within(dialog).getByLabelText('Reason'), 'Our own site was down.');
    api.on('GET /api/applications/12', () =>
      ok(
        anEligibleApplication({
          isLate: true,
          lateAccepted: { at: '2026-12-30T10:00:00.000Z', reason: 'The post was late.' },
          version: 5,
          actions: ['send_to_review'],
        }),
      ),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Accept' }));

    // The page behind the dialog is up to date, without a reload that would empty the field.
    expect(await screen.findByText('The post was late.')).toBeInTheDocument();
    expect(within(dialog).getByRole('alert')).toHaveTextContent(STALE);
    expect(within(dialog).getByLabelText('Reason')).toHaveValue('Our own site was down.');
    await user.click(within(dialog).getByRole('button', { name: 'Reload' }));

    expect(await screen.findByText(/isn't possible any more/)).toBeInTheDocument();
    expect(dialog).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Details' })).toHaveFocus();
  });

  it('tells an Officer that only an Admin can accept a late one', async () => {
    open(
      anEligibleApplication({ isLate: true, beforeReview: ['accept_late'], actions: ['edit'] }),
      officer,
    );

    expect(await screen.findByText(/an Admin has to accept it first/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept…' })).not.toBeInTheDocument();
  });
});

describe('Sending an application to review', () => {
  async function send(app: ReturnType<typeof open>) {
    await app.user.click(await screen.findByRole('button', { name: 'Send to review' }));
    const dialog = screen.getByRole('dialog', { name: 'Send to review' });
    await app.user.click(within(dialog).getByRole('button', { name: 'Send to review' }));
  }

  it('says how many reviews the rules ask for, and shows the reviews from then on', async () => {
    const app = open(anEligibleApplication(), officer);
    app.api.on('POST /api/applications/12/send-to-review', () =>
      ok(
        anEligibleApplication({
          state: 'in_review',
          sentToReview: { at: '2026-12-30T10:00:00.000Z', by: AMARA },
          reviewPlan,
          version: 5,
          actions: [],
        }),
      ),
    );
    expect(await screen.findByRole('tab', { name: 'Details' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Reviews' })).not.toBeInTheDocument();

    await send(app);

    expect(await screen.findByText('In review with 2 reviews.')).toBeInTheDocument();
    expect(await screen.findByRole('tab', { name: 'Reviews' })).toBeInTheDocument();
    expect(await factAbout('Sent to review')).toHaveTextContent(
      '30 Dec 2026, 19:00 by Amara Okafor',
    );
    expect(await factAbout('Review rule')).toHaveTextContent('Default rule');
    expect(app.api.received('POST /api/applications/12/send-to-review')).toEqual([{ version: 4 }]);
  });

  it('names the rule that declined it', async () => {
    const reason = 'Schools apply through a separate scheme';
    const decidingRule: DecidingRule = {
      id: 3,
      name: 'No schools',
      matchMode: 'all',
      conditions: [{ field: 'applicant_type', operator: 'is_one_of', value: ['school'] }],
      applicants: [],
      outcome: { type: 'decline', reason },
    };
    const app = open(anEligibleApplication(), officer);
    app.api.on('POST /api/applications/12/send-to-review', () =>
      ok(
        anEligibleApplication({
          state: 'declined',
          decidingRule,
          decision: { at: '2026-12-30T10:00:00.000Z', awardedMinor: null, declineReason: reason },
          actions: [],
        }),
      ),
    );

    await send(app);

    expect(await screen.findByText('Declined by the rule “No schools”.')).toBeInTheDocument();
    const rule = await factAbout('Review rule');
    expect(rule).toHaveTextContent('Applicant type is one of School');
    expect(rule).toHaveTextContent(`Decline: ${reason}`);
    expect(await factAbout('Declined')).toHaveTextContent(reason);
    expect(screen.queryByRole('tab', { name: 'Reviews' })).not.toBeInTheDocument();
  });

  it('shows what someone else changed before it can be sent again', async () => {
    const app = open(anEligibleApplication(), officer);
    app.api.on('POST /api/applications/12/send-to-review', () =>
      refusal(409, STALE, { code: 'stale_version' }),
    );
    await send(app);
    expect(await screen.findByRole('alert')).toHaveTextContent(STALE);
    expect(screen.queryByText(/What you typed/)).not.toBeInTheDocument();
    app.api.on('GET /api/applications/12', () =>
      ok(anEligibleApplication({ projectTitle: 'Reading buddies 2', version: 5 })),
    );

    await app.user.click(screen.getByRole('button', { name: 'Reload' }));

    expect(await screen.findByRole('dialog', { name: 'Reading buddies 2' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Send to review' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Details' })).toHaveFocus();
  });
});

describe('Declining an application', () => {
  it('needs a reason, which stays when the API refuses it', async () => {
    const { api, user } = open(aScoredApplication());
    api.on('POST /api/applications/12/decline', () =>
      refusal(409, 'An application can only be declined once it is scored', {
        code: 'wrong_state',
      }),
    );

    await user.click(await screen.findByRole('button', { name: 'Decline…' }));
    const dialog = screen.getByRole('dialog', { name: 'Decline application' });
    const reason = within(dialog).getByLabelText('Reason');
    await user.type(reason, 'Out of scope.');
    await user.click(within(dialog).getByRole('button', { name: 'Decline' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/only be declined once/);
    expect(reason).toHaveValue('Out of scope.');
    expect(api.received('POST /api/applications/12/decline')).toEqual([
      { version: 8, reason: 'Out of scope.' },
    ]);
  });
});

describe('Awarding a grant', () => {
  async function openAward(app: ReturnType<typeof open>) {
    await app.user.click(await screen.findByRole('button', { name: 'Award…' }));
    const dialog = screen.getByRole('dialog', { name: 'Award grant' });
    return { dialog, amount: await within(dialog).findByLabelText('Amount to award') };
  }

  it('starts with what was requested, beside the score and what is left', async () => {
    const app = open(aScoredApplication());
    app.api.on('POST /api/applications/12/award', () => ok(anAwardedApplication()));

    const { dialog, amount } = await openAward(app);
    expect(amount).toHaveValue('12500.00');
    expect(dialog).toHaveTextContent('Requested£12,500.00');
    expect(dialog).toHaveTextContent('Score7.50');
    expect(dialog).toHaveTextContent('Left in Spring 2027£20,000.00');
    await app.user.clear(amount);
    await app.user.type(amount, '12,000');
    await app.user.click(within(dialog).getByRole('button', { name: 'Award' }));

    expect(await screen.findByText('Awarded £12,000.00.')).toBeInTheDocument();
    expect(await factAbout('Awarded')).toHaveTextContent('£12,000.0030 Dec 2026, 10:00');
    expect(app.api.received('POST /api/applications/12/award')).toEqual([
      { version: 8, amountMinor: 1_200_000 },
    ]);
  });

  it('says at the field that the amount is more than was requested', async () => {
    const app = open(aScoredApplication());
    app.api.on('POST /api/applications/12/award', () =>
      refusal(422, 'Some values are invalid', {
        details: { fields: { amountMinor: 'Award at most £12,500.00' } },
      }),
    );

    const { dialog, amount } = await openAward(app);
    await app.user.clear(amount);
    await app.user.type(amount, '13,000');
    await app.user.click(within(dialog).getByRole('button', { name: 'Award' }));

    await waitFor(() => expect(amount).toHaveAccessibleDescription(/Award at most £12,500.00/));
    expect(amount).toHaveValue('13,000');
  });

  it('says in the dialog that the budget could not be loaded, and tries again', async () => {
    const app = open(aScoredApplication());
    app.api.on('GET /api/rounds', () => refusal(429, 'Too many requests. Wait a moment.'));
    await app.user.click(await screen.findByRole('button', { name: 'Award…' }));
    const dialog = screen.getByRole('dialog', { name: 'Award grant' });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Too many requests.');
    app.api.on('GET /api/rounds', () => ok([springRound]));

    await app.user.click(within(dialog).getByRole('button', { name: 'Try again' }));

    expect(await within(dialog).findByLabelText('Amount to award')).toHaveValue('12500.00');
  });

  it('offers what is left when others have used up the budget meanwhile', async () => {
    const app = open(aScoredApplication());
    app.api.on('POST /api/applications/12/award', () =>
      refusal(409, 'This award would take the round over its budget. £5,000.00 is left.', {
        code: 'budget_exceeded',
        details: { remaining_minor: 500_000 },
      }),
    );

    const { dialog, amount } = await openAward(app);
    await app.user.click(within(dialog).getByRole('button', { name: 'Award' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('£5,000.00 is left.');
    expect(dialog).toHaveTextContent('Left in Spring 2027£5,000.00');
    await app.user.click(
      within(dialog).getByRole('button', { name: 'Use the £5,000.00 that is left' }),
    );

    expect(amount).toHaveValue('5000.00');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('Paying a grant', () => {
  const account: PayeeBankAccount = {
    payee: { id: HARBOUR.id, name: HARBOUR.name },
    bankAccount: {
      iban: IBAN,
      version: 3,
      savedAt: '2026-12-20T09:00:00.000Z',
      savedBy: 'Dan Hughes',
    },
  };

  /** Opens the dialog and asks for the bank account. */
  async function lookAtAccount(app: ReturnType<typeof open>, answer = account) {
    app.api.on('POST /api/applications/12/bank-account/view', () => ok(answer));
    await app.user.click(await screen.findByRole('button', { name: 'Record payment…' }));
    const dialog = screen.getByRole('dialog', { name: 'Record payment' });
    expect(dialog).toHaveTextContent('the history records who and when');
    expect(app.api.received('POST /api/applications/12/bank-account/view')).toHaveLength(0);
    await app.user.click(within(dialog).getByRole('button', { name: 'Show bank account' }));
    const details = await within(dialog).findByRole('group', { name: 'Payment details' });
    return { dialog, details };
  }

  it('shows the account only when asked, and forgets it when the dialog closes', async () => {
    const app = open(anAwardedApplication());
    const { dialog, details } = await lookAtAccount(app);

    expect(details).toHaveFocus();
    expect(details).toHaveTextContent('GB29 NWBK 6016 1331 9268 19');
    expect(details).toHaveTextContent('Harbour Youth Trust Ltd');
    expect(details).toHaveTextContent('£12,000.00');
    expect(details).toHaveTextContent('20 Dec 2026, 09:00 by Dan Hughes');
    await app.user.click(within(details).getByRole('button', { name: 'Copy IBAN' }));
    expect(await screen.findByText('IBAN copied.')).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe(IBAN);
    await app.user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByText(/GB29/)).not.toBeInTheDocument();
    expect(app.currentPath()).toBe('/applications/12');
    const cached = () => [
      ...app.queryClient.getQueryCache().getAll(),
      ...app.queryClient.getMutationCache().getAll(),
    ];
    await waitFor(() =>
      expect(JSON.stringify(cached().map(({ state }) => state))).not.toContain(IBAN),
    );
  });

  it('records the payment together with the version of the account', async () => {
    const app = open(anAwardedApplication());
    app.api.on('POST /api/applications/12/payment', () =>
      ok(
        anAwardedApplication({
          state: 'disbursed',
          payment: {
            reference: 'BACS-42',
            paidAt: '2026-12-30T11:00:00.000Z',
            recordedBy: admin.name,
          },
          actions: [],
        }),
      ),
    );
    const { dialog } = await lookAtAccount(app);

    await app.user.type(within(dialog).getByLabelText('Payment reference'), 'BACS-42');
    await app.user.click(within(dialog).getByRole('button', { name: 'Record payment' }));

    expect(await screen.findByText('Payment BACS-42 recorded.')).toBeInTheDocument();
    expect(await factAbout('Paid')).toHaveTextContent(
      'Reference BACS-4230 Dec 2026, 11:00 by Tom Whitfield',
    );
    expect(app.api.received('POST /api/applications/12/payment')).toEqual([
      { version: 9, reference: 'BACS-42', bankAccountVersion: 3 },
    ]);
  });

  it('takes a changed account off the screen, and pays only after a new look', async () => {
    const app = open(anAwardedApplication());
    app.api.on('POST /api/applications/12/payment', () =>
      refusal(409, 'The bank account has changed. Look at it again.', {
        code: 'bank_account_changed',
      }),
    );
    const { dialog } = await lookAtAccount(app);
    const reference = within(dialog).getByLabelText('Payment reference');
    await app.user.type(reference, 'BACS-42');
    await app.user.click(within(dialog).getByRole('button', { name: 'Record payment' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/has changed/);
    expect(dialog).not.toHaveTextContent('GB29');
    app.api.on('POST /api/applications/12/bank-account/view', () =>
      ok({
        ...account,
        bankAccount: { ...account.bankAccount, iban: 'DE89370400440532013000', version: 4 },
      }),
    );
    await app.user.click(within(dialog).getByRole('button', { name: 'Show bank account' }));

    expect(await within(dialog).findByText('DE89 3704 0044 0532 0130 00')).toBeInTheDocument();
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(reference).toHaveValue('BACS-42');
    await app.user.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    await waitFor(() =>
      expect(app.api.received('POST /api/applications/12/payment').at(-1)).toEqual({
        version: 9,
        reference: 'BACS-42',
        bankAccountVersion: 4,
      }),
    );
  });

  it('never shows an outdated account again, whatever a second try ends in', async () => {
    const app = open(anAwardedApplication());
    app.api.on('POST /api/applications/12/payment', () =>
      refusal(409, 'The bank account has changed. Look at it again.', {
        code: 'bank_account_changed',
      }),
    );
    const { dialog } = await lookAtAccount(app);
    const pay = () =>
      app.user.click(within(dialog).getByRole('button', { name: 'Record payment' }));
    await app.user.type(within(dialog).getByLabelText('Payment reference'), 'BACS-42');
    await pay();
    await within(dialog).findByRole('button', { name: 'Show bank account' });

    const answer = Promise.withResolvers<Response>();
    app.api.on('POST /api/applications/12/payment', () => answer.promise);
    await pay();
    await waitFor(() =>
      expect(app.api.received('POST /api/applications/12/payment')).toHaveLength(2),
    );
    expect(dialog).not.toHaveTextContent('GB29');
    answer.resolve(refusal(503, 'The database is busy. Try again.'));

    expect(await within(dialog).findByText('The database is busy. Try again.')).toBeVisible();
    expect(dialog).not.toHaveTextContent('GB29');
    expect(within(dialog).getByRole('button', { name: 'Show bank account' })).toBeInTheDocument();
  });

  it('shows the payment that someone else has recorded meanwhile', async () => {
    const app = open(anAwardedApplication());
    const { dialog } = await lookAtAccount(app);
    app.api.on('POST /api/applications/12/payment', () =>
      refusal(409, 'This grant has already been paid.', { code: 'already_paid' }),
    );
    app.api.on('GET /api/applications/12', () =>
      ok(
        anAwardedApplication({
          state: 'disbursed',
          payment: {
            reference: 'BACS-41',
            paidAt: '2026-12-30T11:00:00.000Z',
            recordedBy: 'Dan Hughes',
          },
          actions: [],
        }),
      ),
    );
    await app.user.type(within(dialog).getByLabelText('Payment reference'), 'BACS-42');
    await app.user.click(within(dialog).getByRole('button', { name: 'Record payment' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('already been paid');
    expect(await factAbout('Paid')).toHaveTextContent('Reference BACS-41');
    await app.user.clear(within(dialog).getByLabelText('Payment reference'));
    await app.user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    // The button that opened the dialog is gone.
    expect(dialog).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Details' })).toHaveFocus();
  });

  it('warns when there is no account, but still allows the payment', async () => {
    const app = open(anAwardedApplication());
    app.api.on('POST /api/applications/12/payment', () => ok(anAwardedApplication()));
    const { dialog, details } = await lookAtAccount(app, { ...account, bankAccount: null });

    expect(details).toHaveTextContent('Nobody has entered a bank account');
    await app.user.type(within(dialog).getByLabelText('Payment reference'), 'BACS-42');
    await app.user.click(within(dialog).getByRole('button', { name: 'Record payment' }));

    await waitFor(() =>
      expect(app.api.received('POST /api/applications/12/payment')).toEqual([
        { version: 9, reference: 'BACS-42', bankAccountVersion: null },
      ]),
    );
  });

  it('asks for another way when the browser refuses to copy', async () => {
    const app = open(anAwardedApplication());
    const { details } = await lookAtAccount(app);
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Not allowed'));

    await app.user.click(within(details).getByRole('button', { name: 'Copy IBAN' }));

    expect(await within(details).findByRole('alert')).toHaveTextContent(/copy it yourself/);
  });
});
