import type { Conflict, NamedRecord } from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { applicationQuery } from '../src/api/applications';
import { anApplication } from './support/applications';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { officer, reviewer } from './support/users';

const harbour: NamedRecord = { id: 6, name: 'Harbour Youth Trust' };
const lantern: NamedRecord = { id: 7, name: 'Lantern Reading Project' };

/** Keeps the conflicts the way the API does. */
function startConflictsApi(declared: Conflict[] = []) {
  const api = startFakeApi(reviewer);
  let conflicts = declared;
  api.on('GET /api/conflicts', () => ok(conflicts));
  api.on('GET /api/conflicts/applicants', (_body, query) =>
    ok(
      [harbour, lantern].filter(
        ({ id, name }) =>
          name.toLowerCase().includes(query.get('search') ?? 'nothing without a search') &&
          !conflicts.some(({ applicant }) => applicant.id === id),
      ),
    ),
  );
  api.on('POST /api/conflicts', () => {
    const conflict: Conflict = { applicant: harbour, declaredAt: '2026-12-30T10:00:00.000Z' };
    conflicts = [...conflicts, conflict];
    return ok(conflict);
  });
  api.on('DELETE /api/conflicts/7', () => {
    conflicts = conflicts.filter(({ applicant }) => applicant.id !== lantern.id);
    return new Response(null, { status: 204 });
  });
  // The navigation may count what waits for this reviewer.
  api.on('GET /api/applications/to-review', () =>
    ok({ items: [], nextCursor: null, total: { count: 0, isExact: true } }),
  );
  return api;
}

const declaredEarlier: Conflict = { applicant: lantern, declaredAt: '2026-12-12T09:30:00.000Z' };

describe('declaring a conflict', () => {
  it('finds the applicant by name, and says first what will happen', async () => {
    const api = startConflictsApi();
    const { user } = renderApp('/conflicts');
    expect(await screen.findByText("You haven't declared any conflicts.")).toBeInTheDocument();

    await user.type(screen.getByRole('combobox', { name: 'Applicant' }), 'harb');
    await user.click(await screen.findByRole('option', { name: harbour.name }));
    await user.click(screen.getByRole('button', { name: 'Declare conflict' }));
    const dialog = within(
      screen.getByRole('dialog', { name: 'Declare a conflict with Harbour Youth Trust?' }),
    );
    expect(dialog.getByText(/^Your reviews of this applicant stop counting/)).toBeInTheDocument();
    expect(api.received('POST /api/conflicts')).toHaveLength(0);
    await user.click(dialog.getByRole('button', { name: 'Declare conflict' }));

    const own = within(await screen.findByRole('list', { name: 'Your conflicts' }));
    expect(own.getByText('Harbour Youth Trust')).toBeInTheDocument();
    expect(own.getByText('Declared on 30 Dec 2026')).toBeInTheDocument();
    expect(api.received('POST /api/conflicts')).toEqual([{ applicantId: 6 }]);
    // Ready for the next one, which can't be the same applicant again.
    const combobox = screen.getByRole('combobox', { name: 'Applicant' });
    expect(combobox).toHaveValue('');
    await user.click(combobox);
    await screen.findByRole('option', { name: lantern.name });
    expect(screen.queryByRole('option', { name: harbour.name })).not.toBeInTheDocument();
  });

  it("forgets the applicant's applications, which this person may not see any more", async () => {
    startConflictsApi();
    const { user, queryClient } = renderApp('/conflicts');
    const { queryKey } = applicationQuery(12);
    queryClient.setQueryData(queryKey, anApplication());

    await user.click(await screen.findByRole('combobox', { name: 'Applicant' }));
    await user.click(await screen.findByRole('option', { name: harbour.name }));
    await user.click(screen.getByRole('button', { name: 'Declare conflict' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Declare conflict' }),
    );

    await screen.findByText('Conflict with Harbour Youth Trust declared.');
    expect(queryClient.getQueryData(queryKey)).toBeUndefined();
  });

  it('asks for an applicant first', async () => {
    startConflictsApi();
    const { user } = renderApp('/conflicts');

    await user.click(await screen.findByRole('button', { name: 'Declare conflict' }));

    const combobox = screen.getByRole('combobox', { name: 'Applicant' });
    expect(combobox).toHaveAccessibleDescription('Choose an applicant');
    expect(combobox).toHaveFocus();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows a refusal in the question, and keeps the choice', async () => {
    const api = startConflictsApi();
    api.on('POST /api/conflicts', () => refusal(429, 'Too many requests. Wait a moment.'));
    const { user } = renderApp('/conflicts');

    await user.click(await screen.findByRole('combobox', { name: 'Applicant' }));
    await user.click(await screen.findByRole('option', { name: harbour.name }));
    await user.click(screen.getByRole('button', { name: 'Declare conflict' }));
    const dialog = within(screen.getByRole('dialog'));
    await user.click(dialog.getByRole('button', { name: 'Declare conflict' }));

    expect(await dialog.findByRole('alert')).toHaveTextContent('Too many requests');
    await user.click(dialog.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('combobox', { name: 'Applicant' })).toHaveValue(harbour.name);
  });
});

describe('removing a conflict', () => {
  it('says what comes back and what does not, and gives focus a new place', async () => {
    const api = startConflictsApi([declaredEarlier]);
    const { user } = renderApp('/conflicts');
    expect(await screen.findByText('Declared on 12 Dec 2026')).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Remove conflict with Lantern Reading Project' }),
    );
    const dialog = within(
      screen.getByRole('dialog', { name: 'Remove your conflict with Lantern Reading Project?' }),
    );
    expect(dialog.getByText(/Reviews that stopped counting.* don't come back/)).toBeInTheDocument();
    await user.click(dialog.getByRole('button', { name: 'Remove conflict' }));

    const nothingLeft = await screen.findByText("You haven't declared any conflicts.");
    await waitFor(() => expect(nothingLeft.parentElement).toHaveFocus());
    expect(api.received('DELETE /api/conflicts/7')).toHaveLength(1);
  });
});

describe('the page', () => {
  it('is not for people who give no reviews', async () => {
    const api = startFakeApi(officer);
    renderApp('/conflicts');

    expect(await screen.findByText("You can't open this page")).toBeInTheDocument();
    expect(api.received('GET /api/conflicts')).toHaveLength(0);
  });
});
