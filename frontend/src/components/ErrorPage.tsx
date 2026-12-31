import { useQueryClient, useQueryErrorResetBoundary } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useLocation, useNavigate, useRouteError } from 'react-router';
import { ApiError, describeError } from '../api/errors';
import { Button } from './Button';
import { MessagePage } from './MessagePage';

/**
 * Takes the place of a page that crashed, or whose data couldn't be loaded.
 * Use it as a route's `errorElement`. The router catches the error and logs it to the console.
 */
export function ErrorPage() {
  const error = useRouteError();
  const location = useLocation();
  const navigate = useNavigate();
  const client = useQueryClient();
  const { reset } = useQueryErrorResetBoundary();

  // A failed query would otherwise hand over its old error, without asking again, to a person who
  // leaves this page and comes back to it.
  useEffect(() => {
    client.removeQueries({
      type: 'inactive',
      predicate: ({ state }) => state.status === 'error' && state.data === undefined,
    });
  }, [client]);

  function retry() {
    // The same for a query of this page that failed after the first one did.
    reset();
    // The router draws the page afresh when its location changes, even to the same address.
    void navigate(location, { replace: true });
  }

  return (
    <MessagePage
      title="This page didn't open"
      explanation={
        error instanceof ApiError
          ? describeError(error)
          : 'Something went wrong while showing it. Anything you saved before is safe.'
      }
      action={<Button onClick={retry}>Try again</Button>}
    />
  );
}
