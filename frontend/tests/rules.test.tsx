import type { Applicant, ReviewRule, RuleOutcome, RulePreview, User } from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { anApplication } from './support/applications';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { admin, officer } from './support/users';

const large: ReviewRule = {
  id: 1,
  name: 'Large grants',
  enabled: true,
  matchMode: 'all',
  conditions: [{ field: 'amount', operator: 'greater_than', value: 100_000_00 }],
  applicants: [],
  outcome: {
    type: 'require_reviews',
    reviews: 3,
    group: 'admins',
    people: [],
    priority: 'urgent',
  },
  unavailableUserIds: [],
  version: 4,
};
const twoNamedPeople = {
  type: 'require_reviews',
  reviews: 2,
  group: 'users',
  people: [
    { id: 3, name: 'Priya Shah' },
    { id: 5, name: 'Ana Ruiz' },
  ],
  priority: 'high',
} satisfies RuleOutcome;
const education: ReviewRule = {
  ...large,
  id: 2,
  name: 'Education',
  conditions: [
    { field: 'programme', operator: 'equals', value: 'education' },
    { field: 'amount', operator: 'greater_than', value: 20_000_00 },
  ],
  outcome: twoNamedPeople,
  version: 1,
};
const schools: ReviewRule = {
  ...large,
  id: 3,
  name: 'Schools',
  enabled: false,
  matchMode: 'any',
  conditions: [
    { field: 'applicant_type', operator: 'is_one_of', value: ['school'] },
    { field: 'applicant', operator: 'equals', value: 8 },
  ],
  applicants: [{ id: 8, name: 'Hillside Primary School' }],
  outcome: { type: 'decline', reason: 'Schools apply through a separate scheme' },
  version: 2,
};

const priya: User = {
  id: 3,
  name: 'Priya Shah',
  email: 'priya@riverside.example',
  role: 'reviewer',
  timezone: 'Europe/London',
  deactivatedAt: null,
  createdAt: '2026-11-02T09:00:00.000Z',
};
const users: User[] = [
  priya,
  { ...priya, id: 2, name: 'Tom Whitfield', role: 'admin' },
  { ...priya, id: 1, name: 'Amara Okafor', role: 'officer' },
  { ...priya, id: 5, name: 'Ana Ruiz', deactivatedAt: '2026-12-01T09:00:00.000Z' },
];

const applicants: Applicant[] = [
  { id: 7, name: 'Lantern Reading Project', type: 'charity', bankAccount: null, version: 1 },
  { id: 8, name: 'Hillside Primary School', type: 'school', bankAccount: null, version: 1 },
];

function startRulesApi(rules: ReviewRule[] = [large, education, schools]) {
  const api = startFakeApi(admin);
  api.on('GET /api/rules', () => ok(rules));
  api.on('GET /api/users', () => ok(users));
  api.on('GET /api/applicants', () => ok({ items: applicants, nextCursor: null }));
  return api;
}

/** The card of a rule, which is named after it. */
async function card(name: string) {
  return within(await screen.findByRole('region', { name }));
}

/** The queries for what is inside one card or drawer. */
type Inside = Awaited<ReturnType<typeof card>>;

/** What a card says about when its rule matches. */
function shownConditions(rule: Inside): string[] {
  return within(rule.getByRole('list', { name: 'Conditions' }))
    .getAllByRole('listitem')
    .map(({ textContent }) => textContent.trim());
}

/** The names of the cards from top to bottom. */
function shownOrder(): string[] {
  return screen.getAllByRole('heading', { level: 2 }).map(({ textContent }) => textContent);
}

async function openRule(user: UserEvent, name: string) {
  await user.click(await screen.findByRole('button', { name: `Edit ${name}` }));
  return within(screen.getByRole('dialog', { name }));
}

async function openNewRule(user: UserEvent) {
  await user.click(await screen.findByRole('button', { name: 'New rule' }));
  return within(screen.getByRole('dialog', { name: 'New rule' }));
}

/** The fields of one condition, counted from 1. */
function condition(drawer: Inside, number: number) {
  return within(drawer.getByRole('group', { name: `Condition ${number}` }));
}

describe('the list of rules', () => {
  it('shows them in the order they are checked, in words, and ends with the default', async () => {
    startRulesApi();
    renderApp('/rules');

    const second = await card('Education');
    expect(shownConditions(second)).toEqual([
      'Programme equals Education',
      'AND Amount requested greater than £20,000.00',
    ]);
    expect(second.getByText('2 reviews, Priya Shah, Ana Ruiz, High priority')).toBeVisible();
    const third = await card('Schools');
    expect(shownConditions(third)).toEqual([
      'Applicant type is one of School',
      'OR Applicant equals Hillside Primary School',
    ]);
    expect(third.getByText('Decline: Schools apply through a separate scheme')).toBeInTheDocument();
    expect(third.getByRole('switch', { name: 'Use Schools' })).not.toBeChecked();

    expect(shownOrder()).toEqual(['Large grants', 'Education', 'Schools', 'If no rule matches']);
    const last = await card('If no rule matches');
    expect(last.getByText('2 reviews, All Reviewers, Normal priority')).toBeInTheDocument();
    expect(last.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText(/the first match decides/)).toBeInTheDocument();
  });

  it('warns when too few of the named people can still give a review', async () => {
    startRulesApi([
      { ...education, unavailableUserIds: [5] },
      {
        ...education,
        id: 9,
        name: 'One is enough',
        outcome: { ...twoNamedPeople, reviews: 1 },
        unavailableUserIds: [5],
      },
    ]);
    renderApp('/rules');

    const short = await card('Education');
    expect(short.getByText(/^Ana Ruiz can't give reviews any more/)).toHaveTextContent(
      'only 1 of these people is left for 2 reviews',
    );
    expect((await card('One is enough')).queryByText(/any more/)).not.toBeInTheDocument();
  });

  it('is not for people without the permission', async () => {
    const api = startFakeApi(officer);
    renderApp('/rules');

    expect(await screen.findByText("You can't open this page")).toBeInTheDocument();
    expect(api.received('GET /api/rules')).toHaveLength(0);
  });
});

describe('moving a rule', () => {
  it('sends the whole new order, says it, and leaves focus on the button', async () => {
    const api = startRulesApi();
    api.on('PUT /api/rules/order', () => ok([education, large, schools]));
    const { user } = renderApp('/rules');
    const down = await screen.findByRole('button', { name: 'Move Large grants down' });
    expect(screen.getByRole('button', { name: 'Move Large grants up' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    down.focus();
    await user.keyboard('{Enter}');

    expect(await screen.findByText('Large grants is now number 2 of 3.')).toBeInTheDocument();
    expect(shownOrder().slice(0, 3)).toEqual(['Education', 'Large grants', 'Schools']);
    expect(screen.getByRole('button', { name: 'Move Large grants down' })).toHaveFocus();
    expect(api.received('PUT /api/rules/order')).toEqual([{ ruleIds: [2, 1, 3] }]);
  });

  it('shows the rules as they are now when someone else has changed them', async () => {
    const api = startRulesApi([large, education]);
    const { user } = renderApp('/rules');
    const up = await screen.findByRole('button', { name: 'Move Education up' });
    api.on('PUT /api/rules/order', () => refusal(409, 'Stale.', { code: 'stale_version' }));
    api.on('GET /api/rules', () => ok([large, education, schools]));

    await user.click(up);

    expect(await screen.findByRole('alert')).toHaveTextContent(/Someone else has just changed/);
    await waitFor(() =>
      expect(shownOrder().slice(0, 3)).toEqual(['Large grants', 'Education', 'Schools']),
    );
  });
});

describe('turning a rule on or off', () => {
  it('saves at once, with the version that is shown', async () => {
    const api = startRulesApi();
    api.on('PATCH /api/rules/1', () => ok({ ...large, enabled: false, version: 5 }));
    const { user } = renderApp('/rules');
    const toggle = await screen.findByRole('switch', { name: 'Use Large grants' });
    expect(toggle).toBeChecked();

    await user.click(toggle);
    await waitFor(() => expect(toggle).not.toBeChecked());
    await user.click(toggle);

    await waitFor(() =>
      expect(api.received('PATCH /api/rules/1')).toEqual([
        { version: 4, enabled: false },
        { version: 5, enabled: true },
      ]),
    );
  });

  it('goes back when the API refuses, and says why', async () => {
    const api = startRulesApi();
    api.on('PATCH /api/rules/1', () => refusal(404, 'This rule does not exist.'));
    const { user } = renderApp('/rules');
    const toggle = await screen.findByRole('switch', { name: 'Use Large grants' });

    await user.click(toggle);

    expect(await screen.findByRole('alert')).toHaveTextContent('This rule does not exist.');
    expect(toggle).toBeChecked();
  });
});

describe('deleting a rule', () => {
  it('asks first, and gives focus a new place', async () => {
    const api = startRulesApi([large, education]);
    api.on('DELETE /api/rules/1', () => new Response(null, { status: 204 }));
    const { user } = renderApp('/rules');

    await user.click(await screen.findByRole('button', { name: 'Delete Large grants' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Delete Large grants?' }));
    expect(dialog.getByText(/those it has already decided about/)).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'Delete rule' }));

    expect(await screen.findByText('Large grants deleted.')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Large grants' })).not.toBeInTheDocument();
    expect(screen.getByRole('list', { name: /^Rules in the order/ })).toHaveFocus();
  });
});

describe('previewing a rule', () => {
  const preview: RulePreview = {
    total: { count: 10_000, isExact: false },
    undecided: { count: 1, isExact: true },
    examples: [anApplication({ id: 31, projectTitle: 'Reading buddies' })],
  };

  it('shows what the conditions find, until they change', async () => {
    const api = startRulesApi();
    api.on('POST /api/rules/preview', () => ok(preview));
    const { user } = renderApp('/rules');
    const drawer = await openRule(user, 'Large grants');
    const button = drawer.getByRole('button', { name: 'Preview matches' });

    await user.click(button);

    expect(await drawer.findByText(/fit these conditions/)).toHaveTextContent(
      "10,000+ applications fit these conditions. 1 of them hasn't been sent to review yet.",
    );
    expect(drawer.getByRole('link', { name: /^Reading buddies/ })).toHaveAttribute(
      'href',
      '/applications/31',
    );
    // The name and the outcome don't matter, so they aren't sent.
    expect(api.received('POST /api/rules/preview')).toEqual([
      { matchMode: large.matchMode, conditions: large.conditions },
    ]);

    await user.type(condition(drawer, 1).getByLabelText('Amount'), '1');
    expect(drawer.queryByText(/fit these conditions/)).not.toBeInTheDocument();
    expect(api.received('PATCH /api/rules/1')).toEqual([]);
  });

  it('asks for complete conditions first', async () => {
    const api = startRulesApi([]);
    const { user } = renderApp('/rules');
    const drawer = await openNewRule(user);

    await user.click(drawer.getByRole('button', { name: 'Preview matches' }));
    expect(drawer.getByRole('alert')).toHaveTextContent('Complete every condition first.');
    expect(api.received('POST /api/rules/preview')).toEqual([]);

    api.on('POST /api/rules/preview', () =>
      ok({ ...preview, total: { count: 0, isExact: true }, examples: [] } satisfies RulePreview),
    );
    await user.type(condition(drawer, 1).getByLabelText('Amount'), '5,000');
    expect(drawer.queryByRole('alert')).not.toBeInTheDocument();
    await user.click(drawer.getByRole('button', { name: 'Preview matches' }));
    expect(await drawer.findByText(/No application fits/)).toBeInTheDocument();
  });
});

describe('adding a rule', () => {
  it('builds conditions of every kind, and asks named people', async () => {
    const api = startRulesApi([]);
    api.on('POST /api/rules', () => ok(education));
    const { user } = renderApp('/rules');
    const drawer = await openNewRule(user);
    await user.type(drawer.getByLabelText('Name'), 'Education');
    await user.selectOptions(drawer.getByLabelText('The rule matches when'), 'any');

    expect(condition(drawer, 1).getByLabelText('Amount')).toHaveAccessibleDescription(/GBP/);
    await user.selectOptions(condition(drawer, 1).getByLabelText('How to compare'), 'is one of');
    await user.type(condition(drawer, 1).getByLabelText('Amounts'), '5,000; 10,000.50');

    await user.click(drawer.getByRole('button', { name: 'Add condition' }));
    const field = condition(drawer, 2).getByLabelText('What to look at');
    expect(field).toHaveFocus();
    await user.selectOptions(field, 'Programme');
    // Programmes have no order, so they can't be greater or less than something.
    expect(
      within(condition(drawer, 2).getByLabelText('How to compare'))
        .getAllByRole('option')
        .map(({ textContent }) => textContent),
    ).toEqual(['equals', 'does not equal', 'is one of']);
    await user.selectOptions(condition(drawer, 2).getByLabelText('Programme'), 'Health');

    await user.click(drawer.getByRole('button', { name: 'Add condition' }));
    await user.selectOptions(condition(drawer, 3).getByLabelText('What to look at'), 'Applicant');
    await user.selectOptions(condition(drawer, 3).getByLabelText('How to compare'), 'is one of');
    for (const { name } of applicants) {
      await user.click(condition(drawer, 3).getByRole('combobox', { name: 'Applicant' }));
      await user.click(await drawer.findByRole('option', { name }));
    }
    await user.click(drawer.getByRole('button', { name: 'Remove Lantern Reading Project' }));

    await user.selectOptions(drawer.getByLabelText('Who reviews'), 'Named people');
    // Only those who can give a review: not the Officer, and not the deactivated Reviewer.
    const people = within(await drawer.findByRole('group', { name: 'People' }));
    expect(people.getAllByRole('checkbox')).toHaveLength(2);
    await user.click(people.getByRole('checkbox', { name: /Priya Shah/ }));
    await user.click(people.getByRole('checkbox', { name: /Tom Whitfield/ }));
    await user.selectOptions(drawer.getByLabelText('Priority'), 'High');
    await user.click(drawer.getByRole('button', { name: 'Add rule' }));

    expect(await screen.findByText(/^Education added\./)).toBeInTheDocument();
    expect(api.received('POST /api/rules')).toEqual([
      {
        name: 'Education',
        enabled: true,
        matchMode: 'any',
        conditions: [
          { field: 'amount', operator: 'is_one_of', value: [5_000_00, 10_000_50] },
          { field: 'programme', operator: 'equals', value: 'health' },
          { field: 'applicant', operator: 'is_one_of', value: [8] },
        ],
        outcome: {
          type: 'require_reviews',
          reviews: 2,
          group: 'users',
          userIds: [3, 2],
          priority: 'high',
        },
      },
    ]);
  });

  it('can decline, and says at each field what is missing', async () => {
    const api = startRulesApi([]);
    const { user } = renderApp('/rules');
    const drawer = await openNewRule(user);
    await user.type(drawer.getByLabelText('Name'), 'Schools');
    await user.type(condition(drawer, 1).getByLabelText('Amount'), '24,50');
    await user.click(drawer.getByRole('button', { name: 'Add condition' }));
    await user.selectOptions(
      condition(drawer, 2).getByLabelText('What to look at'),
      'Applicant type',
    );
    await user.selectOptions(drawer.getByLabelText('What the rule does'), 'decline');
    await user.click(drawer.getByRole('button', { name: 'Add rule' }));

    const amount = condition(drawer, 1).getByLabelText('Amount');
    expect(amount).toHaveAccessibleDescription(/^Enter an amount, such as 24,000/);
    expect(amount).toHaveFocus();
    expect(amount).toHaveValue('24,50');
    expect(condition(drawer, 2).getByLabelText('Applicant type')).toHaveAccessibleDescription(
      'Choose a type',
    );
    expect(drawer.getByLabelText('Reason')).toHaveAccessibleDescription(/^Enter a reason/);
    expect(api.received('POST /api/rules')).toHaveLength(0);
  });

  it('wants at least as many people as reviews', async () => {
    startRulesApi([]);
    const { user } = renderApp('/rules');
    const drawer = await openNewRule(user);
    await user.type(drawer.getByLabelText('Name'), 'Education');
    await user.type(condition(drawer, 1).getByLabelText('Amount'), '5000');
    await user.selectOptions(drawer.getByLabelText('Who reviews'), 'Named people');
    await user.click(await drawer.findByRole('checkbox', { name: /Priya Shah/ }));
    await user.click(drawer.getByRole('button', { name: 'Add rule' }));

    expect(drawer.getByRole('group', { name: 'People' })).toHaveAccessibleDescription(
      /Choose at least as many people as reviews$/,
    );
  });
});

describe('changing a rule', () => {
  it('starts from what the rule says, and sends its version', async () => {
    const api = startRulesApi();
    api.on('PATCH /api/rules/2', () => ok({ ...education, version: 2 }));
    const { user } = renderApp('/rules');
    const drawer = await openRule(user, 'Education');

    expect(condition(drawer, 1).getByLabelText('Programme')).toHaveValue('education');
    expect(condition(drawer, 2).getByLabelText('Amount')).toHaveValue('20000.00');
    // Someone who can't review any more stays in view, or nobody could take them out.
    const ana = await drawer.findByRole('checkbox', { name: /Ana Ruiz Can't review any more/ });
    expect(ana).toBeChecked();
    await user.click(ana);
    await user.click(drawer.getByRole('checkbox', { name: /Tom Whitfield/ }));
    await user.click(drawer.getByRole('button', { name: 'Remove condition 1' }));
    expect(drawer.getByRole('button', { name: 'Add condition' })).toHaveFocus();
    await user.click(drawer.getByRole('button', { name: 'Save rule' }));

    expect(await screen.findByText('Education saved.')).toBeInTheDocument();
    expect(api.received('PATCH /api/rules/2')).toEqual([
      {
        version: 1,
        name: 'Education',
        matchMode: 'all',
        conditions: [{ field: 'amount', operator: 'greater_than', value: 20_000_00 }],
        outcome: {
          type: 'require_reviews',
          reviews: 2,
          group: 'users',
          userIds: [3, 2],
          priority: 'high',
        },
      },
    ]);
  });

  it("shows the API's refusal at the condition it is about", async () => {
    const api = startRulesApi();
    api.on('PATCH /api/rules/3', () =>
      refusal(422, 'Some values are not valid', {
        details: { fields: { 'conditions.1.value': 'Choose an applicant from the list' } },
      }),
    );
    const { user } = renderApp('/rules');
    const drawer = await openRule(user, 'Schools');
    const applicant = condition(drawer, 2).getByRole('combobox', { name: 'Applicant' });
    expect(applicant).toHaveValue('Hillside Primary School');

    await user.click(drawer.getByRole('button', { name: 'Save rule' }));

    await drawer.findByText('Choose an applicant from the list');
    expect(applicant).toBeInvalid();
    expect(applicant).toHaveFocus();
  });

  it('asks before a condition that was only removed is lost', async () => {
    startRulesApi();
    const { user } = renderApp('/rules');
    const drawer = await openRule(user, 'Education');

    await user.click(drawer.getByRole('button', { name: 'Remove condition 2' }));
    await user.click(drawer.getByRole('button', { name: 'Cancel' }));

    expect(await screen.findByRole('dialog', { name: /unsaved|changes/i })).toBeInTheDocument();
  });

  it('keeps what was typed when someone else was first, until asked to reload', async () => {
    const api = startRulesApi();
    api.on('PATCH /api/rules/1', () =>
      refusal(409, 'Someone else has changed this.', { code: 'stale_version' }),
    );
    const { user } = renderApp('/rules');
    const drawer = await openRule(user, 'Large grants');
    const name = drawer.getByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'Very large grants');
    await user.click(drawer.getByRole('button', { name: 'Save rule' }));
    const reload = await drawer.findByRole('button', { name: 'Reload' });
    expect(name).toHaveValue('Very large grants');

    api.on('GET /api/rules', () =>
      ok([{ ...large, name: 'Big grants', conditions: schools.conditions, version: 5 }]),
    );
    await user.click(reload);

    await waitFor(() => expect(name).toHaveValue('Big grants'));
    expect(drawer.getAllByRole('group', { name: /^Condition \d/ })).toHaveLength(2);
    await user.click(drawer.getByRole('button', { name: 'Save rule' }));
    await waitFor(() =>
      expect(api.received('PATCH /api/rules/1').at(-1)).toMatchObject({ version: 5 }),
    );
  });
});
