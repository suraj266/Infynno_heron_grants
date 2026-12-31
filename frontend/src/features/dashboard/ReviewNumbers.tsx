import { useQuery } from '@tanstack/react-query';
import { reviewNumbersQuery } from '../../api/dashboard';
import { toReviewQuery } from '../../api/reviews';
import { StatTiles, type Stat } from '../../components/StatTiles';
import { formatCount } from '../../lib/numbers';
import { REVIEWS_PATH } from '../reviews/reviewAddress';
import { CARD_LIMIT } from './cardLimit';

/** How many reviews this person can give, has started and has given. */
export function ReviewNumbers() {
  // The same request as for the list of what to review, which shows a message if it fails.
  const { data: toReview } = useQuery({
    ...toReviewQuery({ limit: CARD_LIMIT }),
    throwOnError: false,
  });
  const { data: own } = useQuery({ ...reviewNumbersQuery, throwOnError: false });
  if (!toReview || !own) return null;

  const { count, isExact } = toReview.total;
  const stats: Stat[] = [
    {
      label: 'You can review',
      value: `${formatCount(count)}${isExact ? '' : '+'}`,
      note: 'applications wait for you',
      to: REVIEWS_PATH,
    },
    { label: 'Started', value: formatCount(own.pending), note: 'still need your scores' },
    { label: 'Submitted', value: formatCount(own.submitted), note: 'reviews with your scores' },
  ];
  return <StatTiles title="Your reviews" stats={stats} />;
}
