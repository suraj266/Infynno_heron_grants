import type { Applicant, Page } from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { aList, anApplication, springRound } from './support/applications';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { admin, officer } from './support/users';

const lantern: Applicant = {
  id: 7,
  name: 'Lantern Reading Project',
  type: 'charity',
  bankAccount: null,
  version: 2,
};
const hillside: Applicant = {
  id: 8,
  name: 'Hillside Primary School',
  type: 'school',
  // Already the next day in Tokyo, where the Officer of these tests is.
  bankAccount: { savedAt: '2026-12-29T20:00:00.000Z', savedBy: 'Sam Carter' },
  version: 1,
};

/** A valid IBAN that is only used in examples. */
const IBAN = 'GB82 WEST 1234 5698 7654 32';

function onePage(...items: Applicant[]): Response {
  const page: Page<Applicant> = { items, nextCursor: null };
  return ok(page);
}

function startApplicantsApi() {
  const api = startFakeApi(officer);
  api.on('GET /api/applicants', () => onePage(hillside, lantern));
  return api;
}

async function openApplicant(user: UserEvent, name: string) {
  await user.click(await screen.findByRole('button', { name }));
  return within(screen.getByRole('dialog', { name }));
}

describe('the list of applicants', () => {
  it('shows whether there is a bank account, and who saved it when', async () => {
    startApplicantsApi();
    renderApp('/applicants');

    await screen.findByText(hillside.name);
    const [, first, second] = within(
      screen.getByRole('table', { name: 'Applicants' }),
    ).getAllByRole('row');
    expect(first).toHaveTextContent(/SchoolSaved 30 Dec 2026 by Sam Carter$/);
    expect(second).toHaveTextContent(/CharityNone$/);
    expect(screen.getByText('2 applicants')).toBeInTheDocument();
  });

  it('searches by name, and says what to do when nothing is found', async () => {
    const api = startApplicantsApi();
    api.on('GET /api/applicants', (_body, query) =>
      query.get('search') === 'lanten' ? onePage() : onePage(lantern),
    );
    const { user, currentPath } = renderApp('/applicants');
    await screen.findByText(lantern.name);

    await user.type(screen.getByLabelText('Search applicants by name'), 'lanten');

    expect(await screen.findByText(/No name contains “lanten”\. Check the spelling/)).toBeVisible();
    expect(currentPath()).toBe('/applicants?search=lanten');
  });

  it('loads more on request, and keeps focus on the button after the last page', async () => {
    const api = startApplicantsApi();
    api.on('GET /api/applicants', (_body, query) =>
      query.get('cursor') === 'after-hillside'
        ? onePage(lantern)
        : ok({ items: [hillside], nextCursor: 'after-hillside' }),
    );
    const { user } = renderApp('/applicants');
    const loadMore = await screen.findByRole('button', { name: 'Load more' });
    expect(screen.queryByText(lantern.name)).not.toBeInTheDocument();

    await user.click(loadMore);

    expect(await screen.findByText(lantern.name)).toBeInTheDocument();
    expect(screen.getByText(hillside.name)).toBeInTheDocument();
    expect(loadMore).toHaveAttribute('aria-disabled', 'true');
    expect(loadMore).toHaveFocus();
  });

  it('keeps the search when it fails, and tries again on request', async () => {
    const api = startApplicantsApi();
    const { user } = renderApp('/applicants');
    await screen.findByText(lantern.name);
    api.on('GET /api/applicants', () => refusal(429, 'Too many requests. Wait a moment.'));

    await user.type(screen.getByLabelText('Search applicants by name'), 'lantern');
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many requests');
    expect(screen.getByLabelText('Search applicants by name')).toHaveValue('lantern');

    api.on('GET /api/applicants', () => onePage(lantern));
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText(lantern.name)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('is not for people without the permission', async () => {
    const api = startFakeApi({ ...officer, permissions: ['reviews.take'] });
    renderApp('/applicants');

    expect(await screen.findByText("You can't open this page")).toBeInTheDocument();
    expect(api.received('GET /api/applicants')).toHaveLength(0);
  });
});

describe('adding an applicant', () => {
  it('goes on to their bank account', async () => {
    const api = startApplicantsApi();
    api.on('POST /api/applicants', () => ok(lantern));
    const { user } = renderApp('/applicants');

    await user.click(await screen.findByRole('button', { name: 'New applicant' }));
    const drawer = within(screen.getByRole('dialog', { name: 'New applicant' }));
    await user.type(drawer.getByLabelText('Name'), lantern.name);
    await user.click(drawer.getByRole('button', { name: 'Add applicant' }));
    expect(drawer.getByLabelText('Type')).toHaveAccessibleDescription('Choose a type');
    await user.selectOptions(drawer.getByLabelText('Type'), 'Charity');
    await user.click(drawer.getByRole('button', { name: 'Add applicant' }));

    const added = within(await screen.findByRole('dialog', { name: lantern.name }));
    expect(added.getByLabelText('IBAN')).toBeInTheDocument();
    expect(api.received('POST /api/applicants')).toEqual([{ name: lantern.name, type: 'charity' }]);
  });
});

describe('changing an applicant', () => {
  it('saves the details and stays open for the bank account', async () => {
    const api = startApplicantsApi();
    const renamed: Applicant = { ...lantern, name: 'Lantern Trust', version: 3 };
    api.on('PATCH /api/applicants/7', () => ok(renamed));
    const { user } = renderApp('/applicants');
    const drawer = await openApplicant(user, lantern.name);

    await user.clear(drawer.getByLabelText('Name'));
    await user.type(drawer.getByLabelText('Name'), 'Lantern Trust');
    await user.click(drawer.getByRole('button', { name: 'Save details' }));

    expect(await drawer.findByText('Details saved.')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Lantern Trust' })).toBeInTheDocument();
    expect(api.received('PATCH /api/applicants/7')).toEqual([
      { version: 2, name: 'Lantern Trust', type: 'charity' },
    ]);
  });

  it('offers to reload when someone else changed them first', async () => {
    const api = startApplicantsApi();
    api.on('PATCH /api/applicants/7', () =>
      refusal(409, 'Someone else has changed this.', { code: 'stale_version' }),
    );
    const { user } = renderApp('/applicants');
    const drawer = await openApplicant(user, lantern.name);
    await user.selectOptions(drawer.getByLabelText('Type'), 'School');
    await user.click(drawer.getByRole('button', { name: 'Save details' }));
    const reload = await drawer.findByRole('button', { name: 'Reload' });
    expect(drawer.getByLabelText('Type')).toHaveValue('school');

    api.on('GET /api/applicants/7', () =>
      ok({ ...lantern, type: 'social_enterprise', version: 3 }),
    );
    await user.click(reload);

    await waitFor(() => expect(drawer.getByLabelText('Type')).toHaveValue('social_enterprise'));

    await user.click(drawer.getByRole('button', { name: 'Save details' }));
    await user.click(await drawer.findByRole('button', { name: 'Reload' }));
    expect(api.received('PATCH /api/applicants/7').at(-1)).toMatchObject({ version: 3 });
  });

  it('finds them again under a new name that the search no longer matches', async () => {
    const api = startApplicantsApi();
    api.on('PATCH /api/applicants/7', () =>
      refusal(409, 'Someone else has changed this.', { code: 'stale_version' }),
    );
    const { user } = renderApp('/applicants?search=reading');
    const drawer = await openApplicant(user, lantern.name);
    await user.type(drawer.getByLabelText('IBAN'), IBAN);
    api.on('GET /api/applicants', () => onePage());
    await user.click(drawer.getByRole('button', { name: 'Save details' }));
    // The list behind the drawer follows by itself.
    await screen.findByText(/No name contains “reading”/);

    api.on('GET /api/applicants/7', () => ok({ ...lantern, name: 'Lantern Trust', version: 3 }));
    await user.click(await drawer.findByRole('button', { name: 'Reload' }));

    expect(await screen.findByRole('dialog', { name: 'Lantern Trust' })).toBeInTheDocument();
    expect(drawer.getByLabelText('Name')).toHaveValue('Lantern Trust');
    expect(drawer.getByLabelText('IBAN')).toHaveValue(IBAN);
  });

  it('shows a new name in the applications that are linked to them', async () => {
    const api = startApplicantsApi();
    let applicant = lantern;
    api.on('GET /api/rounds', () => ok([springRound]));
    api.on('GET /api/applications', () => ok(aList([anApplication()])));
    api.on('GET /api/applications/12', () => ok(anApplication({ applicant })));
    api.on('PATCH /api/applicants/7', () => {
      applicant = { ...lantern, name: 'Lantern Trust', version: 3 };
      return ok(applicant);
    });
    const { user } = renderApp('/applications/12');
    await screen.findByText(/^Lantern Reading Project/);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('link', { name: 'Applicants' }));
    const drawer = await openApplicant(user, lantern.name);

    await user.clear(drawer.getByLabelText('Name'));
    await user.type(drawer.getByLabelText('Name'), 'Lantern Trust');
    await user.click(drawer.getByRole('button', { name: 'Save details' }));
    await drawer.findByText('Details saved.');
    await user.click(drawer.getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('link', { name: 'Applications' }));
    await user.click(await screen.findByRole('link', { name: /Harbour Youth Trust/ }));

    expect(await screen.findByText(/^Lantern Trust/)).toBeInTheDocument();
  });
});

describe('the bank account', () => {
  it('is never shown, and a new one leaves no trace in the page', async () => {
    const api = startApplicantsApi();
    api.on('PUT /api/applicants/7/bank-account', () =>
      ok({ ...lantern, bankAccount: { savedAt: '2026-12-30T10:00:00.000Z', savedBy: 'Amara' } }),
    );
    const { user, queryClient } = renderApp('/applicants');
    const drawer = await openApplicant(user, lantern.name);
    expect(drawer.getByText('None yet')).toBeInTheDocument();
    expect(drawer.getByText(/The number is never shown here/)).toBeInTheDocument();
    const field = drawer.getByLabelText('IBAN');
    expect(field).toHaveAttribute('autocomplete', 'off');

    await user.type(field, IBAN);
    await user.click(drawer.getByRole('button', { name: 'Save bank account' }));

    expect(await drawer.findByText('Bank account saved.')).toBeInTheDocument();
    expect(drawer.getByText('Saved on 30 Dec 2026 by Amara')).toBeInTheDocument();
    expect(drawer.getByLabelText('New IBAN')).toHaveValue('');
    expect(api.received('PUT /api/applicants/7/bank-account')).toEqual([
      { iban: 'GB82WEST12345698765432' },
    ]);

    await user.click(drawer.getByRole('button', { name: 'Close' }));
    expect(queryClient.getMutationCache().getAll()).toHaveLength(0);
  });

  it('is checked before sending', async () => {
    const api = startApplicantsApi();
    const { user } = renderApp('/applicants');
    const drawer = await openApplicant(user, hillside.name);

    await user.type(drawer.getByLabelText('New IBAN'), IBAN.replace('98', '89'));
    await user.click(drawer.getByRole('button', { name: 'Replace bank account' }));

    expect(await drawer.findByText(/Check for a missing or swapped digit/)).toBeInTheDocument();
    expect(drawer.getByLabelText('New IBAN')).toHaveFocus();
    expect(api.received('PUT /api/applicants/8/bank-account')).toHaveLength(0);
  });

  it('can only be entered with the permission for it', async () => {
    startFakeApi({ ...admin, permissions: ['applicants.manage'] }).on('GET /api/applicants', () =>
      onePage(hillside),
    );
    const { user } = renderApp('/applicants');
    const drawer = await openApplicant(user, hillside.name);

    expect(drawer.getByLabelText('Name')).toBeInTheDocument();
    expect(drawer.queryByLabelText('New IBAN')).not.toBeInTheDocument();
  });
});
