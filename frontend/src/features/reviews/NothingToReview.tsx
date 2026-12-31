import { ClipboardCheck } from 'lucide-react';
import { EmptyState } from '../../components/EmptyState';

/** Takes the place of the applications that wait for a review, when there are none. */
export function NothingToReview() {
  return (
    <EmptyState icon={ClipboardCheck}>
      Nothing needs a review from you now. Applications appear here when they are sent to review.
    </EmptyState>
  );
}
