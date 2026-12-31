import type { OrganisationSettings, Round } from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import type { UserEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { roundsQuery } from '../src/api/rounds';
import { aList, anApplication } from './support/applications';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp } from './support/renderApp';
import { admin, officer } from './support/users';

const spring: Round = {
  id: 1,
  name: 'Spring grants',
  currency: 'GBP',
  budgetMinor: 250_000_00,
  awardedMinor: 62_500_00,
  closesOn: '2027-01-31',
  closesTime: '17:00',
  closesAt: '2027-01-31T17:00:00.000Z',
  isClosed: false,
  version: 3,
};
const winter: Round = {
  ...spring,
  id: 2,
  name: 'Winter fund',
  closesOn: '2026-11-30',
  closesTime: '12:00',
  isClosed: true,
};

const settings: OrganisationSettings = {
  name: 'Riverside Community Foundation',
  timezone: 'Europe/London',
  currency: 'GBP',
  defaultClosingTime: '16:30',
  version: 1,
};

/** The card of a round, which is named after it. */
async function card(name: string) {
  return within(await screen.findByRole('region', { name }));
}

async function openRound(user: UserEvent, name: string) {
  await user.click(await screen.findByRole('button', { name: `Edit ${name}` }));
  return within(screen.getByRole('dialog', { name }));
}

/** Replaces what is in a field. */
async function retype(user: UserEvent, field: HTMLElement, text: string) {
  await user.clear(field);
  await user.type(field, text);
}

describe('the list of rounds', () => {
  it('shows when each one closes and what is left of its budget', async () => {
    startFakeApi(admin).on('GET /api/rounds', () => ok([spring, winter]));
    renderApp('/rounds');

    const open = await card('Spring grants');
    expect(open.getByText('Open').parentElement).toHaveTextContent('Open until 31 Jan 2027, 17:00');
    expect(
      open.getByText('£62,500.00 of £250,000.00 awarded, £187,500.00 left'),
    ).toBeInTheDocument();
    const closed = await card('Winter fund');
    expect(closed.getByText('Closed').parentElement).toHaveTextContent(
      'Closed since 30 Nov 2026, 12:00',
    );
    expect(screen.getByText(/by the clock in Europe\/London/)).toBeInTheDocument();
  });

  it('can only be looked at without the permission to manage rounds', async () => {
    startFakeApi(officer).on('GET /api/rounds', () => ok([spring]));
    renderApp('/rounds');

    const round = await card('Spring grants');
    expect(round.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New round' })).not.toBeInTheDocument();
  });

  it('says what to do when there are none', async () => {
    startFakeApi(officer).on('GET /api/rounds', () => ok([]));
    renderApp('/rounds');

    expect(
      await screen.findByText(/An Admin in your organisation can add one/),
    ).toBeInTheDocument();
  });
});

describe('adding a round', () => {
  it("starts from the organisation's closing time, and sends the budget in minor units", async () => {
    const api = startFakeApi(admin);
    let rounds: Round[] = [];
    api.on('GET /api/rounds', () => ok(rounds));
    api.on('GET /api/settings', () => ok(settings));
    api.on('POST /api/rounds', () => {
      rounds = [spring];
      return ok(spring);
    });
    const { user } = renderApp('/rounds');

    await screen.findByText(/start by adding a round/);
    await user.click(screen.getByRole('button', { name: 'New round' }));
    const drawer = within(screen.getByRole('dialog', { name: 'New round' }));
    expect(await drawer.findByLabelText('Closing time')).toHaveValue('16:30');
    expect(drawer.getByLabelText('Budget')).toHaveAccessibleDescription(/GBP/);
    expect(drawer.getByLabelText('Closing date')).toHaveAccessibleDescription(
      /in Europe\/London\. Applications received at this time or later are late/,
    );

    await user.type(drawer.getByLabelText('Name'), 'Spring grants');
    await user.type(drawer.getByLabelText('Budget'), '250,000.50');
    await user.type(drawer.getByLabelText('Closing date'), '2027-01-31');
    await user.click(drawer.getByRole('button', { name: 'Add round' }));

    expect(await screen.findByText('Spring grants added.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await card('Spring grants')).toBeDefined();
    expect(api.received('POST /api/rounds')).toEqual([
      {
        name: 'Spring grants',
        budgetMinor: 250_000_50,
        closesOn: '2027-01-31',
        closesTime: '16:30',
      },
    ]);
  });
});

describe('a closing time in the past', () => {
  const REFUSAL = 'Choose a closing date and time in the future';

  /** Just after midnight in Kolkata, when it is still the day before in London and in UTC. */
  function startAfterMidnightInKolkata() {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-30T19:00:00Z') });
    const timezone = 'Asia/Kolkata';
    const api = startFakeApi({
      ...admin,
      organisation: { ...admin.organisation, timezone },
    });
    api.on('GET /api/rounds', () => ok([spring, winter]));
    api.on('GET /api/settings', () => ok({ ...settings, timezone }));
    api.on('POST /api/rounds', () => ok(spring));
    api.on('PATCH /api/rounds/2', () => ok(winter));
    return api;
  }

  afterEach(() => {
    vi.useRealTimers();
  });

  it('is not offered for a new round, and refused when typed, without asking the API', async () => {
    const api = startAfterMidnightInKolkata();
    const { user } = renderApp('/rounds');
    await user.click(await screen.findByRole('button', { name: 'New round' }));
    const drawer = within(screen.getByRole('dialog', { name: 'New round' }));
    const date = await drawer.findByLabelText('Closing date');
    expect(date).toHaveAttribute('min', '2026-12-31');

    await user.type(drawer.getByLabelText('Name'), 'Spring grants');
    await user.type(drawer.getByLabelText('Budget'), '250000');
    await user.type(date, '2026-12-30');
    await user.click(drawer.getByRole('button', { name: 'Add round' }));

    expect(date).toHaveAccessibleDescription(new RegExp(REFUSAL));
    expect(date).toHaveFocus();
    expect(api.received('POST /api/rounds')).toHaveLength(0);

    // It is 00:30 there, so this very minute is too late and the next one isn't.
    const time = drawer.getByLabelText('Closing time');
    await retype(user, date, '2026-12-31');
    await retype(user, time, '00:30');
    await user.click(drawer.getByRole('button', { name: 'Add round' }));
    expect(await drawer.findByText(REFUSAL)).toBeInTheDocument();
    await retype(user, time, '00:31');
    await user.click(drawer.getByRole('button', { name: 'Add round' }));
    await waitFor(() =>
      expect(api.received('POST /api/rounds')).toEqual([
        expect.objectContaining({ closesOn: '2026-12-31', closesTime: '00:31' }),
      ]),
    );
  });

  it('can stay as it is in a closed round, but not move to another past day', async () => {
    const api = startAfterMidnightInKolkata();
    const { user } = renderApp('/rounds');
    const drawer = await openRound(user, 'Winter fund');
    const date = drawer.getByLabelText('Closing date');
    expect(date).toHaveAttribute('min', '2026-12-31');

    await retype(user, date, '2026-12-15');
    await user.click(drawer.getByRole('button', { name: 'Save round' }));
    expect(await drawer.findByText(REFUSAL)).toBeInTheDocument();
    expect(api.received('PATCH /api/rounds/2')).toHaveLength(0);

    await retype(user, date, winter.closesOn);
    await retype(user, drawer.getByLabelText('Name'), 'Winter 2026');
    await user.click(drawer.getByRole('button', { name: 'Save round' }));
    await waitFor(() =>
      expect(api.received('PATCH /api/rounds/2')).toEqual([
        expect.objectContaining({ name: 'Winter 2026', closesOn: winter.closesOn }),
      ]),
    );
  });
});

describe('changing a round', () => {
  it('shows a new name in the list of applications too', async () => {
    const api = startFakeApi(admin);
    let round = spring;
    const application = anApplication();
    api.on('GET /api/rounds', () => ok([round]));
    api.on('GET /api/applications', () =>
      ok(aList([{ ...application, round: { ...application.round, name: round.name } }])),
    );
    api.on('PATCH /api/rounds/1', () => {
      round = { ...spring, name: 'Spring 2027', version: 4 };
      return ok(round);
    });
    const { user } = renderApp('/applications');
    await screen.findByRole('row', { name: /Harbour.* Spring grants/ });
    await user.click(screen.getByRole('link', { name: 'Rounds' }));
    const drawer = await openRound(user, 'Spring grants');

    await retype(user, drawer.getByLabelText('Name'), 'Spring 2027');
    await user.click(drawer.getByRole('button', { name: 'Save round' }));
    expect(await card('Spring 2027')).toBeDefined();
    await user.click(screen.getByRole('link', { name: 'Applications' }));

    expect(await screen.findByRole('row', { name: /Harbour.* Spring 2027/ })).toBeInTheDocument();
  });

  it('refuses a budget that is not an amount, instead of leaving it as it was', async () => {
    const api = startFakeApi(admin);
    api.on('GET /api/rounds', () => ok([spring]));
    const { user } = renderApp('/rounds');
    const drawer = await openRound(user, 'Spring grants');
    const budget = drawer.getByLabelText('Budget');
    expect(budget).toHaveValue('250000.00');

    await retype(user, budget, '24,50');
    await user.click(drawer.getByRole('button', { name: 'Save round' }));

    expect(budget).toHaveAccessibleDescription(/^Enter an amount, such as 24,000/);
    expect(budget).toHaveFocus();
    expect(api.received('PATCH /api/rounds/1')).toHaveLength(0);
  });

  it("shows the API's refusal at the closing date", async () => {
    const api = startFakeApi(admin);
    api.on('GET /api/rounds', () => ok([spring]));
    api.on('PATCH /api/rounds/1', () =>
      refusal(422, 'Some values are not valid', {
        details: { fields: { closesOn: 'Choose a closing date and time in the future' } },
      }),
    );
    const { user } = renderApp('/rounds');
    const drawer = await openRound(user, 'Spring grants');

    // Fine by the clock of this computer, but not by the one of the API.
    await retype(user, drawer.getByLabelText('Closing date'), '2099-01-31');
    await user.click(drawer.getByRole('button', { name: 'Save round' }));

    await drawer.findByText('Choose a closing date and time in the future');
    expect(drawer.getByLabelText('Closing date')).toBeInvalid();
    expect(drawer.getByLabelText('Closing date')).toHaveFocus();
  });

  it('sends the version that was opened, also when the list has a newer one by now', async () => {
    const api = startFakeApi(admin);
    api.on('GET /api/rounds', () => ok([spring]));
    api.on('PATCH /api/rounds/1', () => ok(spring));
    const { user, queryClient } = renderApp('/rounds');
    const drawer = await openRound(user, 'Spring grants');

    api.on('GET /api/rounds', () => ok([{ ...spring, budgetMinor: 1_00, version: 4 }]));
    await queryClient.invalidateQueries(roundsQuery);
    await screen.findByText(/£1\.00 awarded/);
    await user.click(drawer.getByRole('button', { name: 'Save round' }));

    await waitFor(() =>
      expect(api.received('PATCH /api/rounds/1')).toEqual([
        expect.objectContaining({ version: 3, budgetMinor: 250_000_00 }),
      ]),
    );
  });

  it('keeps what was typed when someone else was first, until asked to reload', async () => {
    const api = startFakeApi(admin);
    api.on('GET /api/rounds', () => ok([spring]));
    api.on('PATCH /api/rounds/1', () =>
      refusal(409, 'Someone else has changed this.', { code: 'stale_version' }),
    );
    const { user } = renderApp('/rounds');
    const drawer = await openRound(user, 'Spring grants');
    const name = drawer.getByLabelText('Name');

    await retype(user, name, 'Spring community grants');
    await user.click(drawer.getByRole('button', { name: 'Save round' }));
    expect(await drawer.findByRole('alert')).toHaveTextContent('Someone else has changed this.');
    expect(name).toHaveValue('Spring community grants');

    const changed: Round = { ...spring, name: 'Spring 2027', version: 4 };
    api.on('GET /api/rounds', () => ok([changed]));
    api.on('PATCH /api/rounds/1', () => ok({ ...changed, version: 5 }));
    await user.click(drawer.getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(name).toHaveValue('Spring 2027'));
    expect(name).toHaveFocus();
    expect(drawer.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Spring 2027' })).toBeInTheDocument();

    await user.click(drawer.getByRole('button', { name: 'Save round' }));
    expect(await screen.findByText('Spring 2027 saved.')).toBeInTheDocument();
    expect(api.received('PATCH /api/rounds/1').at(-1)).toMatchObject({ version: 4 });
  });

  it('keeps what was typed when reloading fails', async () => {
    const api = startFakeApi(admin);
    api.on('GET /api/rounds', () => ok([spring]));
    api.on('PATCH /api/rounds/1', () =>
      refusal(409, 'Someone else has changed this.', { code: 'stale_version' }),
    );
    const { user } = renderApp('/rounds');
    const drawer = await openRound(user, 'Spring grants');

    await retype(user, drawer.getByLabelText('Name'), 'Spring community grants');
    await user.click(drawer.getByRole('button', { name: 'Save round' }));
    api.on('GET /api/rounds', () => refusal(409, 'The rounds are being moved.'));
    await user.click(await drawer.findByRole('button', { name: 'Reload' }));

    expect(await drawer.findByText('The rounds are being moved.')).toBeInTheDocument();
    expect(drawer.getByLabelText('Name')).toHaveValue('Spring community grants');
  });
});
