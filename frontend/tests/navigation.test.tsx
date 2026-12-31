import { useQuery } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import { CalendarRange, FileText } from 'lucide-react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { request } from '../src/api/client';
import { PageHeader } from '../src/components/PageHeader';
import { PAGES, type Page } from '../src/router';
import { notSignedIn, ok, refusal, startFakeApi } from './support/fakeApi';
import { notesPage } from './support/notesPage';
import { renderApp, signIn } from './support/renderApp';
import { admin, officer } from './support/users';

/** The pages everyone may open. The tests about permissions add their own to these. */
const basePages = PAGES.filter(({ path }) => path === '/' || path === '/profile');

const roundsPage: Page = {
  path: '/rounds',
  title: 'Rounds',
  icon: CalendarRange,
  group: 'Manage',
  permission: 'rounds.manage',
  Component: () => <PageHeader title="Funding rounds" />,
};

/** A page that needs two answers. */
const planPage: Page = {
  path: '/plan',
  title: 'Plan',
  icon: FileText,
  Component: function Plan() {
    const { data: goal } = useQuery({
      queryKey: ['goal'],
      queryFn: () => request<string>('GET', '/api/goal'),
    });
    const { data: steps } = useQuery({
      queryKey: ['steps'],
      queryFn: () => request<string>('GET', '/api/steps'),
    });
    return <p>{`${goal}: ${steps}`}</p>;
  },
};

/** Another tab of the same browser. It hears what this one says about the session. */
function openOtherTab() {
  const channel = new BroadcastChannel('heron-grants.session');
  const heard: unknown[] = [];
  channel.onmessage = ({ data }) => heard.push(data);
  onTestFinished(() => channel.close());
  return { heard, reportChange: () => channel.postMessage('changed') };
}

async function navigationLinks(): Promise<string[]> {
  const navigation = await screen.findByRole('navigation', { name: 'Main' });
  return within(navigation)
    .getAllByRole('link')
    .map((link) => link.textContent);
}

describe('navigation', () => {
  it('lists the pages everyone may open, and marks the current one', async () => {
    startFakeApi(officer);
    const { user } = renderApp('/', basePages);

    expect(await navigationLinks()).toEqual(['Dashboard', 'Profile']);
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page');

    await user.click(screen.getByRole('link', { name: 'Profile' }));
    expect(screen.getByRole('link', { name: 'Profile' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current');
    expect(document.title).toBe('Profile - Heron Grants');
    // So that a screen reader announces the new page.
    expect(screen.getByRole('heading', { name: 'Profile', level: 1 })).toHaveFocus();
  });

  it('adds the pages this person has permission for', async () => {
    startFakeApi(admin);
    renderApp('/', [...basePages, roundsPage]);

    expect(await navigationLinks()).toEqual(['Dashboard', 'Rounds', 'Profile']);
    expect(screen.getByRole('list', { name: 'Manage' })).toHaveTextContent('Rounds');
  });

  it('leaves out the label of a group in which this person may open nothing', async () => {
    startFakeApi(officer);
    renderApp('/', [...basePages, roundsPage]);

    expect(await navigationLinks()).toEqual(['Dashboard', 'Profile']);
    expect(screen.queryByText('Manage')).not.toBeInTheDocument();
  });

  it('goes by the permissions and not by the role', async () => {
    startFakeApi({ ...officer, permissions: ['rounds.manage'] });
    renderApp('/rounds', [...basePages, roundsPage]);

    expect(await screen.findByRole('heading', { name: 'Funding rounds' })).toBeInTheDocument();
    expect(await navigationLinks()).toContain('Rounds');
  });

  it('opens and closes the menu on narrow screens', async () => {
    startFakeApi(officer);
    const { user } = renderApp('/');

    const button = await screen.findByRole('button', { name: 'Menu' });
    // What the button says it controls. The styles show or hide it by this attribute.
    const menu = document.getElementById(button.getAttribute('aria-controls') ?? '');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(menu).toHaveAttribute('data-open', 'false');

    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(menu).toHaveAttribute('data-open', 'true');

    await user.click(screen.getByRole('link', { name: 'Profile' }));
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(menu).toHaveAttribute('data-open', 'false');
  });
});

describe('pages that do not open', () => {
  it('explains that the permission is missing', async () => {
    startFakeApi(officer);
    renderApp('/rounds', [...basePages, roundsPage]);

    expect(
      await screen.findByRole('heading', { name: "You can't open this page" }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Funding rounds')).not.toBeInTheDocument();
    expect(await navigationLinks()).toEqual(['Dashboard', 'Profile']);
  });

  it('says so when nothing is at the address', async () => {
    startFakeApi(officer);
    renderApp('/no-such-page');

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(document.title).toBe('Page not found - Heron Grants');
  });

  it('keeps the navigation when a page crashes, and can try again', async () => {
    // React and the router both report the crash to the console, as they should.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    startFakeApi(officer);
    let isBroken = true;
    const Component = () => {
      if (isBroken) throw new Error('secret detail');
      return <PageHeader title="Working again" />;
    };
    const { user } = renderApp('/fragile', [
      ...PAGES,
      { path: '/fragile', title: 'F', icon: FileText, Component },
    ]);

    expect(
      await screen.findByRole('heading', { name: "This page didn't open" }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/secret detail/)).not.toBeInTheDocument();
    expect(await navigationLinks()).toContain('Dashboard');

    isBroken = false;
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Working again' })).toBeInTheDocument();
  });

  it('shows why the data of a page could not be loaded, and asks again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const api = startFakeApi(officer);
    api.on('GET /api/notes', () => refusal(409, 'The notes are being moved.'));
    const { user } = renderApp('/notes', [...PAGES, notesPage]);

    expect(await screen.findByText('The notes are being moved.')).toBeInTheDocument();

    api.on('GET /api/notes', () => ok({ text: 'Call the school' }));
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Call the school')).toBeInTheDocument();
  });

  it('asks again when the person leaves such a page and comes back', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const api = startFakeApi(officer);
    api.on('GET /api/notes', () => refusal(409, 'The notes are being moved.'));
    const { user } = renderApp('/notes', [...PAGES, notesPage]);
    await screen.findByText('The notes are being moved.');

    await user.click(screen.getByRole('link', { name: 'Dashboard' }));
    await screen.findByText('Your account');
    api.on('GET /api/notes', () => ok({ text: 'Call the school' }));
    await user.click(screen.getByRole('link', { name: 'Notes' }));

    expect(await screen.findByText('Call the school')).toBeInTheDocument();
  });

  it('asks again for everything, also for what failed later', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const api = startFakeApi(officer);
    const steps = Promise.withResolvers<Response>();
    api.on('GET /api/goal', () => refusal(409, 'The goal is being moved.'));
    api.on('GET /api/steps', () => steps.promise);
    const { user, queryClient } = renderApp('/plan', [...PAGES, planPage]);
    await screen.findByText('The goal is being moved.');
    steps.resolve(refusal(409, 'The steps are being moved.'));
    await waitFor(() => expect(queryClient.getQueryState(['steps'])?.status).toBe('error'));

    api.on('GET /api/goal', () => ok('A new roof'));
    api.on('GET /api/steps', () => ok('Ask a builder'));
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('A new roof: Ask a builder')).toBeInTheDocument();
  });
});

describe('an API that fails when the app starts', () => {
  it('goes unnoticed when it answers in the end', async () => {
    const api = startFakeApi(officer);
    let failuresLeft = 2;
    api.on('GET /api/session', () =>
      failuresLeft-- > 0 ? refusal(503, 'The API is starting.') : ok(officer),
    );
    renderApp('/');

    expect(await navigationLinks()).toContain('Dashboard');
    expect(api.received('GET /api/session')).toHaveLength(3);
  });

  it('is explained when it keeps failing, and can be tried again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const api = startFakeApi(officer);
    api.on('GET /api/session', () => refusal(503, 'The API is starting.'));
    const { user } = renderApp('/');

    expect(await screen.findByText('The API is starting.')).toBeInTheDocument();
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();

    api.on('GET /api/session', () => ok(officer));
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await navigationLinks()).toContain('Dashboard');
  });
});

describe('the end of a session', () => {
  it('asks to sign in again when the API refuses a later request, then returns', async () => {
    const api = startFakeApi(officer);
    api.on('GET /api/notes', notSignedIn);
    api.acceptSignInAs(officer);
    const { user, currentPath } = renderApp('/', [...PAGES, notesPage]);
    await screen.findByRole('navigation', { name: 'Main' });

    api.endSession();
    await user.click(screen.getByRole('link', { name: 'Notes' }));

    expect(await screen.findByText(/Your session has ended/)).toBeInTheDocument();
    expect(currentPath()).toBe('/sign-in?return=%2Fnotes');

    api.on('GET /api/notes', () => ok({ text: 'Call the school' }));
    await signIn(user);
    expect(await screen.findByText('Call the school')).toBeInTheDocument();
    expect(currentPath()).toBe('/notes');
  });

  it('forgets everything on signing out, so the next person sees none of it', async () => {
    const api = startFakeApi(officer);
    api.on('GET /api/notes', () => ok({ text: "Amara's notes" }));
    const { user, queryClient, currentPath } = renderApp('/notes', [...PAGES, notesPage]);
    await screen.findByText("Amara's notes");

    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    await screen.findByLabelText('Email');
    // Not back to Notes: the next person starts at the dashboard.
    expect(currentPath()).toBe('/sign-in');
    expect(queryClient.getQueryData(['notes'])).toBeUndefined();
    expect(JSON.stringify(queryClient.getQueriesData({}))).not.toContain('Amara');

    const answer = Promise.withResolvers<Response>();
    api.on('GET /api/notes', () => answer.promise);
    api.acceptSignInAs(admin);
    await signIn(user, admin.email);
    await user.click(await screen.findByRole('link', { name: 'Notes' }));
    expect(await screen.findByText('Still loading')).toBeInTheDocument();
    answer.resolve(ok({ text: "Tom's notes" }));
    expect(await screen.findByText("Tom's notes")).toBeInTheDocument();
  });

  it('forgets everything when someone else has signed in from another tab', async () => {
    const api = startFakeApi(officer);
    api.on('GET /api/notes', () => ok({ text: "Amara's notes" }));
    const { queryClient } = renderApp('/notes', [...PAGES, notesPage]);
    await screen.findByText("Amara's notes");

    const answer = Promise.withResolvers<Response>();
    api.on('GET /api/session', () => ok(admin));
    api.on('GET /api/notes', () => answer.promise);
    await queryClient.invalidateQueries({ queryKey: ['session'] });

    expect(await screen.findByText('Tom Whitfield')).toBeInTheDocument();
    expect(screen.queryByText("Amara's notes")).not.toBeInTheDocument();
    answer.resolve(ok({ text: "Tom's notes" }));
    expect(await screen.findByText("Tom's notes")).toBeInTheDocument();
  });

  it('forgets everything when someone else signs in elsewhere after the session ended', async () => {
    const api = startFakeApi(officer);
    api.on('GET /api/notes', () => ok({ text: "Amara's notes" }));
    const { queryClient } = renderApp('/notes', [...PAGES, notesPage]);
    await screen.findByText("Amara's notes");
    api.endSession();
    await queryClient.invalidateQueries({ queryKey: ['session'] });
    await screen.findByText(/Your session has ended/);

    api.on('GET /api/session', () => ok(admin));
    api.on('GET /api/notes', () => Promise.withResolvers<Response>().promise);
    await queryClient.invalidateQueries({ queryKey: ['session'] });

    expect(await screen.findByText('Tom Whitfield')).toBeInTheDocument();
    expect(screen.getByText('Still loading')).toBeInTheDocument();
  });

  it('forgets everything when a saved change turns out to be made as someone else', async () => {
    const api = startFakeApi(officer);
    api.on('GET /api/notes', () => ok({ text: "Amara's notes" }));
    api.on('PATCH /api/me', () => ok(admin));
    const { user } = renderApp('/notes', [...PAGES, notesPage]);
    await screen.findByText("Amara's notes");

    api.on('GET /api/notes', () => Promise.withResolvers<Response>().promise);
    await user.click(screen.getByRole('link', { name: 'Profile' }));
    await user.click(await screen.findByRole('button', { name: 'Save timezone' }));
    expect(await screen.findByText('Tom Whitfield')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'Notes' }));

    expect(await screen.findByText('Still loading')).toBeInTheDocument();
  });

  it('sends one request, however often Sign out is pressed', async () => {
    const api = startFakeApi(officer);
    const answer = Promise.withResolvers<Response>();
    api.on('DELETE /api/session', () => answer.promise);
    const { user } = renderApp('/');

    await user.click(await screen.findByRole('button', { name: 'Sign out' }));
    await user.click(await screen.findByRole('button', { name: 'Signing out' }));

    answer.resolve(new Response(null, { status: 204 }));
    await screen.findByLabelText('Email');
    expect(api.received('DELETE /api/session')).toHaveLength(1);
  });

  it('does not pretend to be signed out when the API could not be reached', async () => {
    const api = startFakeApi(officer);
    api.on('DELETE /api/session', () => Promise.reject(new TypeError('Failed to fetch')));
    const { user } = renderApp('/');

    await user.click(await screen.findByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('You are still signed in.');
    expect(await navigationLinks()).toContain('Dashboard');
  });
});

describe('a session shared with other tabs', () => {
  it('tells them when the session ends, and when someone signs in or out', async () => {
    const otherTab = openOtherTab();
    const api = startFakeApi(officer);
    api.on('GET /api/notes', notSignedIn);
    api.acceptSignInAs(admin);
    const { user } = renderApp('/', [...PAGES, notesPage]);

    await user.click(await screen.findByRole('link', { name: 'Notes' }));
    await screen.findByText(/Your session has ended/);
    await waitFor(() => expect(otherTab.heard).toHaveLength(1));

    api.on('GET /api/notes', () => ok({ text: "Tom's notes" }));
    await signIn(user, admin.email);
    await screen.findByText("Tom's notes");
    await waitFor(() => expect(otherTab.heard).toHaveLength(2));

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByLabelText('Email');
    await waitFor(() => expect(otherTab.heard).toHaveLength(3));
  });

  it('follows their changes, without a message back that they would answer', async () => {
    const otherTab = openOtherTab();
    const api = startFakeApi(officer);
    api.acceptSignInAs(officer);
    const { user } = renderApp('/');
    await screen.findByText('Amara Okafor');

    api.on('GET /api/session', () => ok(admin));
    otherTab.reportChange();
    expect(await screen.findByText('Tom Whitfield')).toBeInTheDocument();

    api.on('GET /api/session', notSignedIn);
    otherTab.reportChange();
    expect(await screen.findByLabelText('Email')).toBeInTheDocument();

    // Messages arrive in order, so an answer to the two above would be here before this one.
    await signIn(user);
    await screen.findByText('Amara Okafor');
    await waitFor(() => expect(otherTab.heard).not.toHaveLength(0));
    expect(otherTab.heard).toHaveLength(1);
  });
});
