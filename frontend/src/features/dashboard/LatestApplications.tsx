import { useQuery } from '@tanstack/react-query';
import { Files } from 'lucide-react';
import { applicationsQuery } from '../../api/applications';
import { EmptyState } from '../../components/EmptyState';
import { StateChip } from '../../components/StateChip';
import { formatDate } from '../../lib/dates';
import { applicationPath, APPLICATIONS_PATH } from '../applications/listAddress';
import { useCurrentUser } from '../auth/currentUser';
import { ApplicationsCard } from './ApplicationsCard';
import { CARD_LIMIT } from './cardLimit';

/** The applications that came in last, so that new work is seen without looking for it. */
export function LatestApplications() {
  const { timezone } = useCurrentUser();
  const { data, error } = useQuery({
    ...applicationsQuery({ limit: CARD_LIMIT }),
    // Shown in the card, because the rest of the page works without it.
    throwOnError: false,
  });

  return (
    <ApplicationsCard
      title="Latest applications"
      allPath={APPLICATIONS_PATH}
      applications={data?.items}
      error={error}
      pathOf={applicationPath}
      facts={({ state, receivedAt }) => (
        <>
          <StateChip state={state} />
          {formatDate(receivedAt, timezone)}
        </>
      )}
      empty={
        <EmptyState icon={Files}>
          No applications yet. They appear here as soon as the first PDF is uploaded.
        </EmptyState>
      }
    />
  );
}
