import { useQuery } from '@tanstack/react-query';
import { Navigate, Outlet, useLocation } from 'react-router';
import { sessionQuery } from '../../api/session';
import { Loading } from '../../components/Loading';
import { LiveUpdates } from '../live/LiveUpdates';
import { CurrentUserContext } from './currentUser';
import { SIGN_IN_PATH, signInAddress } from './returnAddress';

/** Lets signed-in people through to the pages inside it, and sends everyone else to sign in. */
export function RequireSession() {
  const { data: session } = useQuery(sessionQuery);
  const location = useLocation();

  if (session === undefined) return <Loading />;
  if (session.status === 'signed_out') return <Navigate to={SIGN_IN_PATH} replace />;
  if (session.status !== 'signed_in') return <Navigate to={signInAddress(location)} replace />;

  return (
    // The key starts every page afresh if someone else signs in from another tab.
    <CurrentUserContext key={session.user.id} value={session.user}>
      <LiveUpdates>
        <Outlet />
      </LiveUpdates>
    </CurrentUserContext>
  );
}
