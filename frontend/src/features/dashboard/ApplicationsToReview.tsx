import { useQuery } from '@tanstack/react-query';
import { toReviewQuery } from '../../api/reviews';
import { Chip } from '../../components/Chip';
import { PriorityBadge } from '../../components/PriorityBadge';
import { formatDate } from '../../lib/dates';
import { useCurrentUser } from '../auth/currentUser';
import { NothingToReview } from '../reviews/NothingToReview';
import { REVIEWS_PATH, toReviewPath } from '../reviews/reviewAddress';
import { ApplicationsCard } from './ApplicationsCard';
import { CARD_LIMIT } from './cardLimit';

/** The applications that wait for a review by this person, starting with the most urgent. */
export function ApplicationsToReview() {
  const { timezone } = useCurrentUser();
  const { data, error } = useQuery({
    ...toReviewQuery({ limit: CARD_LIMIT }),
    // Shown in the card, because the rest of the page works without it.
    throwOnError: false,
  });

  return (
    <ApplicationsCard
      title="To review"
      allPath={REVIEWS_PATH}
      applications={data?.items}
      error={error}
      pathOf={toReviewPath}
      facts={({ priority, hasPlace, receivedAt }) => (
        <>
          {hasPlace && <Chip tone="purple">Your review is open</Chip>}
          {priority && <PriorityBadge priority={priority} />}
          {formatDate(receivedAt, timezone)}
        </>
      )}
      empty={<NothingToReview />}
    />
  );
}
