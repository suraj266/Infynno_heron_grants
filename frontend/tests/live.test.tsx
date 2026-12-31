import type { ApplicationDetail } from '@heron/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { aList, anApplication, springRound } from './support/applications';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { fakeLive } from './support/fakeLive';
import { renderApp } from './support/renderApp';
import { admin, officer, reviewer } from './support/users';

const NOTICE = 'This has changed since you opened it.';

/** An API with one application, which a test can change as if someone else had done it. */
function startApi() {
  let application = anApplication({
    state: 'eligibility',
    assignedOfficer: { id: officer.id, name: officer.name },
    actions: ['edit', 'decline'],
  });
  const api = startFakeApi(officer);
  api.on('GET /api/applications', () => ok(aList([application])));
  api.on('GET /api/applications/12', () => ok(application));
  api.on('GET /api/applicants', () => ok({ items: [], nextCursor: null }));
  api.on('GET /api/rounds', () => ok([springRound]));
  return {
    api,
    /** Changes the application, without the page hearing of it. */
    change: (differences: Partial<ApplicationDetail>) => {
      application = { ...application, version: application.version + 1, ...differences };
    },
  };
}

/** What the API sends to a page that shows the application. */
function announceChange() {
  fakeLive.say({ type: 'application_changed', applicationId: 12 });
  fakeLive.say({ type: 'list_changed' });
}

/** Waits until the list shows a text. */
async function inList(text: RegExp): Promise<HTMLElement> {
  const table = await screen.findByRole('table', { name: 'Applications' });
  return within(table).findByText(text);
}

const viewers = () => screen.queryByText(/also viewing this/)?.textContent;

/** Makes the browser say that nobody looks at the tab, or that someone does again. */
function setHidden(isHidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, value: isHidden });
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: isHidden ? 'hidden' : 'visible',
  });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
}

describe('A change by someone else', () => {
  afterEach(() => setHidden(false));

  it('shows in the list without reloading', async () => {
    const { change } = startApi();
    renderApp('/applications');
    expect(await inList(/Reading buddies/)).toBeInTheDocument();
    expect(fakeLive.address()).toBe('ws://localhost:3000/api/live');

    change({ projectTitle: 'Writing buddies' });
    fakeLive.say({ type: 'list_changed' });

    expect(await inList(/Writing buddies/)).toBeInTheDocument();
  });

  it('shows in the open application and in the list behind it', async () => {
    const { change } = startApi();
    renderApp('/applications/12');
    const drawer = await screen.findByRole('dialog', { name: 'Reading buddies' });
    await within(drawer).findByRole('button', { name: 'Edit' });

    change({ projectTitle: 'Writing buddies', state: 'declined', actions: [] });
    announceChange();

    expect(await screen.findByRole('dialog', { name: 'Writing buddies' })).toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Applications', hidden: true });
    expect(await within(table).findByText(/Writing buddies/)).toBeInTheDocument();
  });

  it('waits while nobody looks at the tab', async () => {
    const { api, change } = startApi();
    renderApp('/applications');
    await inList(/Reading buddies/);
    const requests = () => api.received('GET /api/applications').length;
    const before = requests();

    setHidden(true);
    change({ projectTitle: 'Writing buddies' });
    fakeLive.say({ type: 'list_changed' });
    expect(requests()).toBe(before);

    setHidden(false);
    expect(await inList(/Writing buddies/)).toBeInTheDocument();
  });

  it('loads the list once for many changes in a row', async () => {
    const { api } = startApi();
    renderApp('/applications');
    await inList(/Reading buddies/);
    const before = api.received('GET /api/applications').length;

    vi.useFakeTimers({ shouldAdvanceTime: true });
    for (let change = 0; change < 50; change += 1) fakeLive.say({ type: 'list_changed' });
    await vi.advanceTimersByTimeAsync(10_000);

    // At once for the first, and once more for all the others.
    expect(api.received('GET /api/applications')).toHaveLength(before + 2);
  });
});

describe('A form that is open while someone else saves', () => {
  it('says so at once, keeps what was typed, and offers the new values', async () => {
    const { change } = startApi();
    const { user } = renderApp('/applications/12');
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const title = screen.getByLabelText('Project title');
    await user.clear(title);
    await user.type(title, 'My own title');
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();

    change({ projectTitle: 'Writing buddies', charityNumber: '7654321' });
    announceChange();

    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    expect(title).toHaveValue('My own title');
    expect(screen.getByText(/What you typed is still here/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(title).toHaveValue('Writing buddies'));
    expect(screen.getByLabelText('Charity number')).toHaveValue('7654321');
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });

  it('still sends the old version, so that the API refuses it', async () => {
    const { api, change } = startApi();
    const stale = 'Someone else has changed this since you opened it.';
    api.on('PATCH /api/applications/12', () =>
      refusal(409, stale, { code: 'stale_version', details: { current_version: 2 } }),
    );
    const { user } = renderApp('/applications/12');
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Project title'), '!');
    change({ projectTitle: 'Writing buddies' });
    announceChange();
    await screen.findByText(NOTICE);

    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(stale);
    expect(api.received('PATCH /api/applications/12')).toMatchObject([{ version: 1 }]);
    // One message is enough.
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Reload' })).toHaveLength(1);
  });

  it('says nothing about a change that it made itself', async () => {
    const { api, change } = startApi();
    api.on('PATCH /api/applications/12', () => {
      change({ projectTitle: 'Reading buddies!' });
      // The news can be faster than the answer.
      announceChange();
      return ok(anApplication({ projectTitle: 'Reading buddies!', version: 2, actions: ['edit'] }));
    });
    const { user } = renderApp('/applications/12');
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.type(screen.getByLabelText('Project title'), '!');
    const seen = vi.fn();
    const observer = new MutationObserver(() => {
      if (screen.queryByText(NOTICE)) seen();
    });
    observer.observe(document.body, { childList: true, subtree: true });

    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByText('Changes saved.')).toBeInTheDocument();
    observer.disconnect();
    expect(seen).not.toHaveBeenCalled();
  });

  it('also says so in a dialog, whose application may have moved on', async () => {
    const { change } = startApi();
    const { user } = renderApp('/applications/12');
    await user.click(await screen.findByRole('button', { name: 'Decline…' }));
    const dialog = await screen.findByRole('dialog', { name: /Decline/ });
    await user.type(within(dialog).getByRole('textbox'), 'Outside our area');

    change({ state: 'in_review', actions: [] });
    announceChange();

    expect(await within(dialog).findByText(NOTICE)).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox')).toHaveValue('Outside our area');
    await user.click(within(dialog).getByRole('button', { name: 'Reload' }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(
      screen.getByText("This has already been done or isn't possible any more."),
    ).toBeInTheDocument();
  });
});

describe('Who else is viewing', () => {
  it('is shown on the application, and nowhere after leaving it', async () => {
    startApi();
    const { user } = renderApp('/applications/12');
    await screen.findByRole('button', { name: 'Edit' });
    await waitFor(() => expect(fakeLive.shown()).toBe(12));
    expect(viewers()).toBeUndefined();

    const say = (people: { id: number; name: string }[]) =>
      fakeLive.say({ type: 'viewers', applicationId: 12, viewers: people });
    const others = [admin, reviewer].map(({ id, name }) => ({ id, name }));
    say(others.slice(0, 1));
    expect(viewers()).toContain('Tom Whitfield is also viewing this');
    say(others);
    expect(viewers()).toContain('Tom Whitfield and Priya Shah are also viewing this');
    say([
      ...others,
      { id: 8, name: 'Ben Carter' },
      { id: 9, name: 'Mia' },
      { id: 10, name: 'Zoe' },
    ]);
    expect(viewers()).toContain('Tom Whitfield, Priya Shah, Ben Carter and 2 others are also');
    say([]);
    expect(viewers()).toBeUndefined();

    await user.keyboard('{Escape}');
    await waitFor(() => expect(fakeLive.shown()).toBeNull());
  });

  it('is not mixed up between applications', async () => {
    startApi();
    renderApp('/applications/12');
    await screen.findByRole('button', { name: 'Edit' });
    fakeLive.say({ type: 'viewers', applicationId: 11, viewers: [{ id: 2, name: 'Tom' }] });
    expect(viewers()).toBeUndefined();
  });
});

describe('When the connection is lost', () => {
  it('connects again, says what it shows, and catches up on what it missed', async () => {
    const { change } = startApi();
    renderApp('/applications/12');
    await screen.findByRole('button', { name: 'Edit' });
    await waitFor(() => expect(fakeLive.shown()).toBe(12));
    fakeLive.say({ type: 'viewers', applicationId: 12, viewers: [{ id: 2, name: 'Tom' }] });

    fakeLive.drop();
    // Nobody can say any more who is there.
    expect(viewers()).toBeUndefined();
    change({ projectTitle: 'Writing buddies' });

    expect(await screen.findByRole('dialog', { name: 'Writing buddies' })).toBeInTheDocument();
    expect(fakeLive.count()).toBe(2);
    expect(fakeLive.shown()).toBe(12);
  });

  it('goes to the sign-in page if the session has ended', async () => {
    const { api } = startApi();
    const { currentPath } = renderApp('/applications');
    await inList(/Reading buddies/);
    api.endSession();
    fakeLive.drop();

    expect(await screen.findByLabelText('Password')).toBeInTheDocument();
    expect(currentPath()).toContain('/sign-in');
    expect(fakeLive.isConnected()).toBe(false);
  });

  it('notices when nothing arrives any more', async () => {
    startApi();
    renderApp('/applications');
    await inList(/Reading buddies/);
    vi.useFakeTimers();
    // From here on the time is ours.
    fakeLive.say({ type: 'alive' });
    await vi.advanceTimersByTimeAsync(40_000);
    fakeLive.say({ type: 'alive' });
    await vi.advanceTimersByTimeAsync(40_000);
    expect(fakeLive.count()).toBe(1);

    await vi.advanceTimersByTimeAsync(12_000);
    expect(fakeLive.count()).toBe(2);
    expect(fakeLive.isConnected()).toBe(true);
  });

  it('tries less often the longer it takes, and stops when the person signs out', async () => {
    startApi();
    const { user } = renderApp('/applications');
    await inList(/Reading buddies/);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const waits: number[] = [];
    fakeLive.dropForGood();
    let waited = 0;
    while (waits.length < 8) {
      const before = fakeLive.count();
      await vi.advanceTimersByTimeAsync(500);
      waited += 500;
      if (fakeLive.count() === before) continue;
      waits.push(waited);
      waited = 0;
    }
    expect(waits[0]).toBeLessThanOrEqual(1_000);
    expect(waits[4]).toBeGreaterThanOrEqual(8_000);
    expect(Math.max(...waits)).toBeLessThanOrEqual(30_500);

    vi.useRealTimers();
    await user.click(screen.getByRole('button', { name: /Sign out/ }));
    await screen.findByLabelText('Password');
    expect(fakeLive.isConnected()).toBe(false);
  });
});
