import type { ApplicationDetail, User } from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  aList,
  anApplication,
  anUnreadApplication,
  read,
  springRound,
} from './support/applications';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { admin, officer } from './support/users';

const AMARA = { id: officer.id, name: officer.name };
const STALE = 'Someone else has changed this since you opened it. Reload to see their changes.';

/** Opens application 12 at its own address, as from a link that someone sent. */
function open(application: ApplicationDetail, user = officer) {
  const api = startFakeApi(user);
  api.on('GET /api/rounds', () => ok([springRound]));
  api.on('GET /api/applications/12', () => ok(application));
  return { api, ...renderApp('/applications/12') };
}

/** What is said about one value, such as "Amount requested". */
async function valueOf(label: string) {
  const term = await screen.findByText(label, { selector: 'dt' });
  return term.parentElement;
}

describe('An application', () => {
  it('shows its key facts when it is opened by its address', async () => {
    open(
      anApplication({
        isLate: true,
        roundClosesAt: '2026-12-18T17:00:00.000Z',
        applicant: { id: 7, name: 'Harbour Youth Trust Ltd', type: 'charity' },
        assignedOfficer: AMARA,
      }),
    );

    const drawer = await screen.findByRole('dialog', { name: 'Reading buddies' });
    expect(drawer).toHaveTextContent('Submitted');
    expect(drawer).toHaveTextContent('Late');
    expect(await valueOf('Applicant')).toHaveTextContent('Harbour Youth Trust Ltd (charity)');
    expect(await valueOf('Received')).toHaveTextContent(
      '29 Dec 2026, 05:30. The round closed on 18 Dec 2026, 17:00 (Europe/London).',
    );
    expect(await valueOf('Officer')).toHaveTextContent('Amara Okafor');
  });

  it('shows how sure each value is, and which ones to check', async () => {
    const application = anApplication({ contactEmail: null });
    open({
      ...application,
      extracted: application.extracted && {
        ...application.extracted,
        amountRequestedMinor: read(1_250_000, {
          confidence: 0.4,
          warning: 'Two amounts were found',
        }),
        contactEmail: read(null, { confidence: 0 }),
      },
    });

    expect(await valueOf('Applicant name')).toHaveTextContent('High confidence (0.95)');
    expect(await valueOf('Applicant name')).toHaveTextContent('Form: Harbour Youth Trust');
    const amount = await valueOf('Amount requested');
    expect(amount).toHaveTextContent('£12,500.00');
    expect(amount).toHaveTextContent('Low confidence (0.40)');
    expect(amount).toHaveTextContent('Two amounts were found');
    expect(await valueOf('Contact email')).toHaveTextContent('MissingNot found');
    expect(screen.getByText(/2 values need checking/)).toBeInTheDocument();
  });

  it('shows what was read originally when a person has corrected a value', async () => {
    open(anApplication({ amountRequestedMinor: 1_500_000 }));

    const amount = await valueOf('Amount requested');
    expect(amount).toHaveTextContent('£15,000.00');
    expect(amount).toHaveTextContent('Corrected');
    expect(amount).toHaveTextContent('Read as £12,500.00.');
    expect(screen.queryByText(/need checking/)).not.toBeInTheDocument();
  });

  it('says that the PDF is being read, and then shows the values by itself', async () => {
    const { api } = open(anUnreadApplication({ receivedAt: new Date().toISOString() }));

    expect(await screen.findByText(/The PDF is being read/)).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'harbour.pdf' })).toBeInTheDocument();
    api.on('GET /api/applications/12', () => ok(anApplication()));

    expect(await valueOf('Applicant name')).toHaveTextContent('Harbour Youth Trust');
  });

  it('asks less often about a PDF that has been waiting for long', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date('2026-12-30T09:00:00Z') });
    const { api } = open(anUnreadApplication({ receivedAt: '2026-12-30T08:59:00.000Z' }));
    await screen.findByText(/The PDF is being read/);
    const requests = () => api.received('GET /api/applications/12').length;

    await vi.advanceTimersByTimeAsync(10_000);
    expect(requests()).toBe(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(requests()).toBe(2);
  });

  it('opens one drawer, and names the tab, before the application has loaded', async () => {
    const { api } = open(anApplication());
    const answer = Promise.withResolvers<Response>();
    api.on('GET /api/applications/12', () => answer.promise);
    const drawer = await screen.findByRole('dialog', { name: 'Application' });
    expect(document.title).toMatch(/^Application\b(?!s)/);

    answer.resolve(ok(anApplication()));

    expect(await screen.findByRole('dialog', { name: 'Reading buddies' })).toBe(drawer);
    expect(document.title).toMatch(/^Reading buddies/);
  });

  it('explains why a PDF could not be read, and what to do about it', async () => {
    open(
      anUnreadApplication({
        processingStatus: 'failed',
        processingError: 'This PDF is a scan without any text.',
        actions: ['pick_up'],
      }),
    );

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This PDF is a scan without any text.');
    expect(alert).toHaveTextContent('Pick the application up to type them in yourself.');
  });

  it('shows the PDF itself', async () => {
    const { user } = open(anApplication());

    await user.click(await screen.findByRole('tab', { name: 'Document' }));

    expect(screen.getByTitle('PDF: harbour.pdf')).toHaveAttribute(
      'src',
      expect.stringContaining('/api/applications/12/document'),
    );
    expect(screen.getByRole('link', { name: /harbour.pdf/ })).toHaveAttribute('target', '_blank');
  });

  it('says so when it does not exist, and leaves the list usable', async () => {
    const { api, user, currentPath } = open(anApplication());
    api.on('GET /api/applications/12', () => refusal(404, "This application doesn't exist"));

    expect(await screen.findByRole('alert')).toHaveTextContent("This application doesn't exist");
    await user.click(screen.getByRole('button', { name: 'Close' }));

    expect(currentPath()).toBe('/applications');
    expect(screen.getByRole('heading', { name: 'Applications' })).toBeInTheDocument();
  });
});

describe('Closing an application', () => {
  it('moves focus to the heading of the list when it was opened from another page', async () => {
    const api = startFakeApi(officer);
    api.on('GET /api/rounds', () => ok([springRound]));
    api.on('GET /api/applications', () => ok(aList([anApplication()])));
    api.on('GET /api/applications/12', () => ok(anApplication()));
    const { user } = renderApp('/');
    await user.click(await screen.findByRole('link', { name: /Harbour Youth Trust/ }));
    await screen.findByRole('dialog', { name: 'Reading buddies' });

    await user.click(screen.getByRole('button', { name: 'Close' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Applications' })).toHaveFocus();
  });
});

describe('Picking an application up', () => {
  it('shows the new state in the list behind it as well', async () => {
    const { api, user } = open(anApplication());
    const pickedUp = anApplication({ state: 'eligibility', assignedOfficer: AMARA, version: 2 });
    api.on('GET /api/applications', () => ok(aList([anApplication()])));
    api.on('POST /api/applications/12/pick-up', () => {
      api.on('GET /api/applications', () => ok(aList([pickedUp])));
      return ok(pickedUp);
    });
    const row = await screen.findByRole('row', { name: /Harbour Youth Trust/ });
    expect(row).toHaveTextContent('Submitted');

    await user.click(await screen.findByRole('button', { name: 'Pick up' }));

    await waitFor(() =>
      expect(screen.getByRole('row', { name: /Harbour Youth Trust/ })).toHaveTextContent(
        'Eligibility',
      ),
    );
  });

  it('makes the Officer responsible, who can then edit it', async () => {
    const { api, user } = open(anApplication({ version: 3 }));
    api.on('POST /api/applications/12/pick-up', () =>
      ok(
        anApplication({
          state: 'eligibility',
          assignedOfficer: AMARA,
          version: 4,
          actions: ['edit'],
        }),
      ),
    );

    await user.click(await screen.findByRole('button', { name: 'Pick up' }));

    expect(await screen.findByRole('button', { name: 'Edit' })).toHaveFocus();
    expect(screen.getByText(/^Picked up/)).toBeInTheDocument();
    expect(await valueOf('Officer')).toHaveTextContent('Amara Okafor');
    expect(api.received('POST /api/applications/12/pick-up')).toEqual([{ version: 3 }]);
  });

  it('offers to reload when someone else was quicker', async () => {
    const { api, user } = open(anApplication());
    api.on('POST /api/applications/12/pick-up', () =>
      refusal(409, STALE, { code: 'stale_version' }),
    );

    await user.click(await screen.findByRole('button', { name: 'Pick up' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(STALE);
    api.on('GET /api/applications/12', () =>
      ok(anApplication({ assignedOfficer: { id: 9, name: 'Dan Hughes' }, actions: [] })),
    );
    await user.click(screen.getByRole('button', { name: 'Reload' }));

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(await valueOf('Officer')).toHaveTextContent('Dan Hughes');
    expect(screen.queryByRole('button', { name: 'Pick up' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Details' })).toHaveFocus();
  });

  it('keeps the reason, and says so, when reloading fails', async () => {
    const { api, user } = open(anApplication());
    api.on('POST /api/applications/12/pick-up', () =>
      refusal(409, STALE, { code: 'stale_version' }),
    );
    await user.click(await screen.findByRole('button', { name: 'Pick up' }));
    api.on('GET /api/applications/12', () => refusal(429, 'Too many requests. Wait a moment.'));

    await user.click(await screen.findByRole('button', { name: 'Reload' }));

    expect(await screen.findByText('Too many requests. Wait a moment.')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(STALE);
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });

  it('offers only what the API allows', async () => {
    open(anApplication({ state: 'in_review', actions: [] }));

    await valueOf('Applicant name');
    for (const name of ['Pick up', 'Edit', 'Assign to…']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
  });
});

describe('Assigning an application', () => {
  const person = (id: number, name: string, differences: Partial<User> = {}): User => ({
    id,
    name,
    email: `user-${id}@riverside.example`,
    role: 'officer',
    timezone: 'Europe/London',
    deactivatedAt: null,
    createdAt: '2026-01-05T09:00:00.000Z',
    ...differences,
  });

  it('offers active people who may process applications, and assigns the chosen one', async () => {
    const { api, user } = open(
      anApplication({ assignedOfficer: AMARA, state: 'eligibility', actions: ['assign', 'edit'] }),
      admin,
    );
    api.on('GET /api/users', () =>
      ok([
        person(officer.id, officer.name),
        person(2, 'Tom Whitfield', { role: 'admin' }),
        person(3, 'Priya Nair', { role: 'reviewer' }),
        person(4, 'Dan Hughes', { deactivatedAt: '2026-10-01T10:00:00.000Z' }),
        person(5, 'Helena Stone'),
      ]),
    );
    api.on('POST /api/applications/12/assign', () =>
      ok(anApplication({ assignedOfficer: { id: 5, name: 'Helena Stone' }, version: 2 })),
    );

    await user.click(await screen.findByRole('button', { name: 'Assign to…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Assign application' });
    const choice = await within(dialog).findByLabelText('Assign to');
    expect(
      within(choice)
        .getAllByRole('option')
        .map(({ textContent }) => textContent),
    ).toEqual(['Choose a person', 'Tom Whitfield (Admin)', 'Helena Stone (Officer)']);

    await user.click(within(dialog).getByRole('button', { name: 'Assign' }));
    expect(choice).toHaveAccessibleDescription(/Choose a person/);

    await user.selectOptions(choice, 'Helena Stone (Officer)');
    await user.click(within(dialog).getByRole('button', { name: 'Assign' }));

    expect(await screen.findByText('Assigned to Helena Stone.')).toBeInTheDocument();
    expect(dialog).not.toBeInTheDocument();
    expect(api.received('POST /api/applications/12/assign')).toEqual([
      { version: 1, officerId: 5 },
    ]);
  });
});
