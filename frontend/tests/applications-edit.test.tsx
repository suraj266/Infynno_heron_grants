import type { Applicant, ApplicationDetail } from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { anApplication, springRound } from './support/applications';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { officer } from './support/users';

/** The application after the Officer has picked it up. */
function aPickedUpApplication(differences: Partial<ApplicationDetail> = {}) {
  return anApplication({
    state: 'eligibility',
    assignedOfficer: { id: officer.id, name: officer.name },
    actions: ['edit'],
    version: 4,
    ...differences,
  });
}

const harbour: Applicant = {
  id: 7,
  name: 'Harbour Youth Trust',
  type: 'charity',
  bankAccount: null,
  version: 1,
};

/** Opens application 12 with its form. The list of applicants holds only the given ones. */
async function openForm(applicants: Applicant[] = [harbour]) {
  const searches: (string | null)[] = [];
  const api = startFakeApi(officer);
  api.on('GET /api/rounds', () => ok([springRound]));
  api.on('GET /api/applications/12', () => ok(aPickedUpApplication()));
  api.on('GET /api/applicants', (_body, query) => {
    searches.push(query.get('search'));
    return ok({ items: applicants, nextCursor: null });
  });
  api.on('PATCH /api/applications/12', () => ok(aPickedUpApplication({ version: 5 })));
  const app = renderApp('/applications/12?state=eligibility');
  await app.user.click(await screen.findByRole('button', { name: 'Edit' }));
  await screen.findByLabelText('Applicant name');
  return { api, searches, ...app };
}

const applicantBox = () => screen.getByRole('combobox', { name: 'Applicant' });
const save = () => screen.getByRole('button', { name: 'Save changes' });

describe('Editing an application', () => {
  it('saves corrected values, and sends an empty field as a missing value', async () => {
    const { api, user } = await openForm();

    await user.clear(screen.getByLabelText('Amount requested'));
    await user.type(screen.getByLabelText('Amount requested'), '15,000.50');
    await user.clear(screen.getByLabelText('Contact email'));
    await user.selectOptions(
      screen.getByLabelText('Programme', { selector: 'dialog *' }),
      'Health',
    );
    await user.click(save());

    expect(await screen.findByText('Changes saved.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Details' })).toHaveFocus();
    expect(api.received('PATCH /api/applications/12')).toEqual([
      {
        version: 4,
        applicantId: null,
        applicantName: 'Harbour Youth Trust',
        charityNumber: '1123581',
        projectTitle: 'Reading buddies',
        amountRequestedMinor: 1_500_050,
        projectStartDate: '2027-04-12',
        durationMonths: 12,
        contactEmail: null,
        programme: 'health',
      },
    ]);
  });

  it('says what is wrong at each field, and sends nothing', async () => {
    const { api, user } = await openForm();

    await user.type(screen.getByLabelText('Amount requested'), ' pounds');
    await user.type(screen.getByLabelText('Duration in months'), '.5');
    await user.click(save());

    expect(screen.getByLabelText('Amount requested')).toBeInvalid();
    expect(screen.getByLabelText('Amount requested')).toHaveFocus();
    expect(screen.getByLabelText('Duration in months')).toHaveAccessibleDescription(
      'Enter a whole number of months',
    );
    expect(api.received('PATCH /api/applications/12')).toEqual([]);
  });

  it('links the applicant that was named in the PDF with one click', async () => {
    const { api, searches, user } = await openForm();

    await user.click(await screen.findByRole('button', { name: 'Link to Harbour Youth Trust' }));
    expect(applicantBox()).toHaveValue('Harbour Youth Trust');
    expect(applicantBox()).toHaveFocus();
    await user.click(save());

    await waitFor(() =>
      expect(api.received('PATCH /api/applications/12')).toMatchObject([{ applicantId: 7 }]),
    );
    expect(searches).toEqual(['Harbour Youth Trust']);
  });

  it('keeps the form when searching for an applicant fails, and searches again', async () => {
    const { api, user } = await openForm();
    await user.type(screen.getByLabelText('Project title'), ' for all');
    api.on('GET /api/applicants', () => refusal(429, 'Too many requests. Wait a moment.'));

    await user.type(applicantBox(), 'Harb');
    expect(await screen.findAllByText('Too many requests. Wait a moment.')).not.toHaveLength(0);
    expect(screen.getByLabelText('Project title')).toHaveValue('Reading buddies for all');

    // Closed and opened again, still with the text that couldn't be searched for.
    api.on('GET /api/applicants', () => ok({ items: [harbour], nextCursor: null }));
    await user.keyboard('{Escape}{ArrowDown}');
    expect(await screen.findByRole('option', { name: /Harbour Youth Trust/ })).toBeInTheDocument();
  });

  it('is finished as soon as the API has saved, however long the list takes', async () => {
    const { api, user } = await openForm();
    await user.type(screen.getByLabelText('Project title'), ' for all');
    api.on('GET /api/applications', () => new Promise(() => undefined));

    await user.click(save());

    expect(await screen.findByText('Changes saved.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  });

  it('adds an applicant that is not in the list yet, and links it', async () => {
    const { api, user } = await openForm([]);
    api.on('POST /api/applicants', () => ok({ ...harbour, id: 8 }));

    await user.click(await screen.findByRole('button', { name: 'Add new applicant' }));
    const dialog = await screen.findByRole('dialog', { name: 'New applicant' });
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Harbour Youth Trust');
    await user.selectOptions(within(dialog).getByLabelText('Type'), 'Charity');
    await user.click(within(dialog).getByRole('button', { name: 'Add applicant' }));

    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(applicantBox()).toHaveValue('Harbour Youth Trust');
    expect(applicantBox()).toHaveFocus();
    await user.click(save());
    await waitFor(() =>
      expect(api.received('PATCH /api/applications/12')).toMatchObject([{ applicantId: 8 }]),
    );
  });

  it('keeps what was typed when someone else has changed it, until told to reload', async () => {
    const { api, user } = await openForm();
    api.on('PATCH /api/applications/12', () =>
      refusal(409, 'Someone else has changed this since you opened it.', { code: 'stale_version' }),
    );
    const title = screen.getByLabelText('Project title');

    await user.type(title, ' for all');
    await user.click(save());
    expect(await screen.findByRole('alert')).toHaveTextContent('Someone else has changed this');
    expect(title).toHaveValue('Reading buddies for all');

    api.on('GET /api/applications/12', () =>
      ok(aPickedUpApplication({ version: 9, projectTitle: 'Reading friends' })),
    );
    await user.click(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(title).toHaveValue('Reading friends'));
    api.on('PATCH /api/applications/12', () => ok(aPickedUpApplication({ version: 10 })));
    await user.click(save());

    await screen.findByText('Changes saved.');
    expect(api.received('PATCH /api/applications/12').at(-1)).toMatchObject({
      version: 9,
      projectTitle: 'Reading friends',
    });
  });

  it('asks before typed text is lost', async () => {
    const { user, currentPath } = await openForm();
    await user.type(screen.getByLabelText('Charity number'), '9');

    await user.keyboard('{Escape}');
    const question = await screen.findByRole('dialog', { name: 'Discard your changes?' });
    expect(currentPath()).toBe('/applications/12?state=eligibility');

    await user.click(within(question).getByRole('button', { name: 'Keep editing' }));
    expect(question).not.toBeInTheDocument();
    expect(screen.getByLabelText('Charity number')).toHaveValue('11235819');

    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(await screen.findByRole('button', { name: 'Discard changes' }));
    expect(screen.queryByLabelText('Charity number')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(currentPath()).toBe('/applications/12?state=eligibility');
  });

  it('goes on to where the person was heading after they discard their changes', async () => {
    const { user, currentPath } = await openForm();
    await user.type(screen.getByLabelText('Charity number'), '9');

    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(await screen.findByRole('button', { name: 'Discard changes' }));

    await waitFor(() => expect(currentPath()).toBe('/applications?state=eligibility'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes at once when nothing was changed', async () => {
    const { user } = await openForm();

    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog', { name: /Discard/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  });
});
