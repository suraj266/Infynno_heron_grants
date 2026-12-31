import { useOutlet } from 'react-router';
import { PageHeader } from '../../components/PageHeader';
import { ViewLinks } from '../../components/ViewLinks';
import { useListLocation } from '../applications/listAddress';
import { readReviewsView, reviewsAddress } from './reviewAddress';
import { TakenReviews } from './TakenReviews';
import { WaitingReviews } from './WaitingReviews';

/**
 * The applications that this person can review, and those they took a review of. For people who
 * don't see all applications, this is the way to them. One can be open in a drawer on top.
 */
export function ReviewsPage() {
  const { search } = useListLocation();
  const { view, cursor } = readReviewsView(search);
  const drawer = useOutlet();

  return (
    <>
      <PageHeader
        title="Reviews"
        description="Applications that need a review from you, and the ones you took."
        isBehindDrawer={drawer !== null}
      />
      <ViewLinks
        label="Reviews"
        views={[
          { label: 'To review', to: reviewsAddress('waiting'), isCurrent: view === 'waiting' },
          { label: 'Your reviews', to: reviewsAddress('taken'), isCurrent: view === 'taken' },
        ]}
      />
      {view === 'waiting' ? <WaitingReviews cursor={cursor} /> : <TakenReviews cursor={cursor} />}
      {drawer}
    </>
  );
}
