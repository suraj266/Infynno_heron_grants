import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ok, refusal, startFakeApi } from './support/fakeApi';
import { renderApp, signIn } from './support/renderApp';
import { officer } from './support/users';

describe('signing in', () => {
  it('opens the dashboard and shows who is signed in', async () => {
    const api = startFakeApi();
    api.acceptSignInAs(officer);
    const { user, currentPath } = renderApp('/');

    await signIn(user, '  Amara@Riverside.example ');

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Amara Okafor');
    expect(currentPath()).toBe('/');
    expect(document.title).toBe('Dashboard - Heron Grants');
    expect(api.received('POST /api/session')).toEqual([
      { email: 'amara@riverside.example', password: 'correct horse battery' },
    ]);
  });

  it('goes on to the page that was asked for', async () => {
    startFakeApi().acceptSignInAs(officer);
    const { user, currentPath } = renderApp('/profile?from=email#password');

    await signIn(user);

    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument();
    expect(currentPath()).toBe('/profile?from=email#password');
  });

  it('stays inside the app when the return address is another site', async () => {
    startFakeApi().acceptSignInAs(officer);
    const { user, currentPath } = renderApp('/sign-in?return=%2F%2Fevil.example%2Fprofile');

    await signIn(user);

    await screen.findByRole('navigation', { name: 'Main' });
    expect(currentPath()).toBe('/');
  });

  it('goes straight on when there already is a session', async () => {
    startFakeApi(officer);
    const { currentPath } = renderApp('/sign-in?return=%2Fprofile');

    expect(await screen.findByRole('heading', { name: 'Profile' })).toBeInTheDocument();
    expect(currentPath()).toBe('/profile');
  });

  it('says so when the details are wrong, and keeps the email', async () => {
    startFakeApi().on('POST /api/session', () =>
      refusal(401, 'The email or password is wrong. Check both and try again.'),
    );
    const { user } = renderApp('/sign-in');

    await signIn(user);

    expect(await screen.findByRole('alert')).toHaveTextContent('The email or password is wrong');
    expect(screen.getByLabelText('Email')).toHaveValue('amara@riverside.example');
    expect(screen.queryByText(/session has ended/)).not.toBeInTheDocument();
  });

  it('says when to try again after too many attempts', async () => {
    startFakeApi().on('POST /api/session', () =>
      refusal(429, 'Too many requests.', { headers: { 'Retry-After': '61' } }),
    );
    const { user } = renderApp('/sign-in');

    await signIn(user);

    // Rounded up: after one minute it would still be refused.
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again in 2 minutes.');
  });

  it('explains itself when the API gives no usable answer', async () => {
    startFakeApi().on('POST /api/session', () => new Response('<h1>502</h1>', { status: 502 }));
    const { user } = renderApp('/sign-in');

    await signIn(user);

    expect(await screen.findByRole('alert')).toHaveTextContent("isn't responding properly");
  });

  it('finds mistakes before sending, and moves to the first one', async () => {
    const api = startFakeApi();
    const { user } = renderApp('/sign-in');

    await user.click(await screen.findByRole('button', { name: 'Sign in' }));

    const email = screen.getByLabelText('Email');
    expect(email).toHaveFocus();
    expect(email).toBeInvalid();
    expect(email).toHaveAccessibleDescription('Enter a valid email address');
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('Enter your password');
    expect(api.received('POST /api/session')).toHaveLength(0);

    // The message goes once the person starts to correct the value.
    await user.type(email, 'a');
    expect(email).not.toHaveAttribute('aria-invalid');
    expect(email).not.toHaveAccessibleDescription();
  });

  it('has the end of the session read out with the field that takes focus', async () => {
    const api = startFakeApi(officer);
    const { user, queryClient } = renderApp('/profile');
    await screen.findByRole('heading', { name: 'Profile' });
    api.endSession();
    await queryClient.invalidateQueries({ queryKey: ['session'] });

    const email = await screen.findByLabelText('Email');
    const message = 'Your session has ended. Sign in to go back to the page you were on.';
    expect(email).toHaveFocus();
    expect(email).toHaveAccessibleDescription(message);

    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(email).toHaveAccessibleDescription(`Enter a valid email address ${message}`);
  });

  it('sends the form once, however often the button is pressed', async () => {
    const api = startFakeApi();
    const answer = Promise.withResolvers<Response>();
    api.on('POST /api/session', () => answer.promise);
    const { user } = renderApp('/sign-in');

    await signIn(user);
    const button = await screen.findByRole('button', { name: 'Signing in' });
    await user.dblClick(button);
    await user.type(screen.getByLabelText('Password'), '{Enter}');
    // Some password managers submit the form themselves, without pressing the button.
    fireEvent.submit(screen.getByLabelText('Password'));

    answer.resolve(ok(officer));
    await waitFor(() => expect(button).not.toBeInTheDocument());
    expect(api.received('POST /api/session')).toHaveLength(1);
  });

  it('can show the password', async () => {
    startFakeApi();
    const { user } = renderApp('/sign-in');

    const password = await screen.findByLabelText('Password');
    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveAttribute('autocomplete', 'current-password');
    await user.click(screen.getByRole('button', { name: 'Show password' }));
    expect(password).toHaveAttribute('type', 'text');
    await user.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(password).toHaveAttribute('type', 'password');
  });
});
