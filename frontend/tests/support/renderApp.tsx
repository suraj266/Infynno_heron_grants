import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { createQueryClient } from '../../src/api/queryClient';
import { createRoutes, type Page } from '../../src/router';

/** Starts the whole app at an address, as `main.tsx` does. A test can bring its own pages. */
export function renderApp(path: string, pages?: readonly Page[]) {
  const router = createMemoryRouter(createRoutes(pages), { initialEntries: [path] });
  const queryClient = createQueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  return {
    queryClient,
    user: userEvent.setup(),
    /** The address the app is at now. */
    currentPath: () => {
      const { pathname, search, hash } = router.state.location;
      return pathname + search + hash;
    },
    /** What the browser's own Back button does. */
    goBack: () => act(() => router.navigate(-1)),
  };
}

/** Fills in the sign-in page and sends it. */
export async function signIn(user: UserEvent, email = 'amara@riverside.example') {
  await user.type(await screen.findByLabelText('Email'), email);
  await user.type(screen.getByLabelText('Password'), 'correct horse battery');
  await user.click(screen.getByRole('button', { name: 'Sign in' }));
}
