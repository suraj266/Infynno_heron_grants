import {
  REVIEW_GROUP_LABELS,
  type ApplicationDetail,
  type ReviewAction,
  type ReviewPlan,
} from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { ClipboardPen, DoorOpen, Star, UserRoundPlus, Users } from 'lucide-react';
import { useId, useState } from 'react';
import { describeError } from '../../api/errors';
import { submitReviewMutation, takePlaceMutation } from '../../api/reviews';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { DescriptionList, type Description } from '../../components/DescriptionList';
import { ProgressBar } from '../../components/ProgressBar';
import { SectionLabel } from '../../components/SectionLabel';
import { useToast } from '../../components/toastContext';
import { useFocusAfterChange } from '../../lib/useFocusAfterChange';
import { can, useCurrentUser } from '../auth/currentUser';
import { AddReviewerDialog } from './AddReviewerDialog';
import { MoveReviewDialog } from './MoveReviewDialog';
import { ReviewCard } from './ReviewCard';
import { ReviewerShortage } from './ReviewerShortage';
import { ReviewForm } from './ReviewForm';
import styles from './ReviewsTab.module.css';

interface ReviewsTabProps {
  application: ApplicationDetail;
  /** The application's own. There is none before it is sent to review, and no tab either. */
  reviewPlan: ReviewPlan;
}

/** The reviews of an application: which it needs, who gives them, and what they say. */
export function ReviewsTab({ application, reviewPlan }: ReviewsTabProps) {
  const { required, submitted, areScoresHidden } = reviewPlan;
  const { id, finalScore, reviews, actions } = application;
  const user = useCurrentUser();
  const showToast = useToast();
  const take = useMutation(takePlaceMutation);
  const submit = useMutation(submitReviewMutation);
  const [movedId, setMovedId] = useState<number>();
  const [isAdding, setIsAdding] = useState(false);
  const isAllowed = (action: ReviewAction) => actions.includes(action);

  const ownReview = reviews.find(
    ({ reviewer, status }) => reviewer.id === user.id && status !== 'void',
  );
  const openReview = isAllowed('submit_review') ? ownReview : undefined;
  // Whoever moves reviews has to know who has one, so the API only keeps the scores from them.
  const hiddenPart = can(user, 'reviews.move') ? 'scores' : 'reviews';
  const movedReview = reviews.find((review) => review.id === movedId);
  // Taking a place, submitting and moving each take their own button away.
  const sectionRef = useFocusAfterChange(
    [movedId, ...reviews.map((review) => `${review.id} ${review.status}`)].join(', '),
  );

  return (
    <section ref={sectionRef} className={styles.reviews} aria-label="Reviews" tabIndex={-1}>
      <ProgressBar value={submitted} max={required}>
        {submitted} of {required} {required === 1 ? 'review' : 'reviews'} submitted
      </ProgressBar>
      <DescriptionList items={describePlan(reviewPlan, finalScore)} />
      <ReviewerShortage reviewPlan={reviewPlan} canAdd={isAllowed('add_reviewer')} />

      {(isAllowed('take_review') || isAllowed('add_reviewer')) && (
        <div className={styles.buttons}>
          {isAllowed('take_review') && (
            <Button
              icon={ClipboardPen}
              isBusy={take.isPending}
              busyLabel="Taking a place"
              onClick={() =>
                take.mutate(id, {
                  onSuccess: () => showToast('The place is yours. You can now give your scores.'),
                })
              }
            >
              Take a review place
            </Button>
          )}
          {isAllowed('add_reviewer') && (
            <Button variant="secondary" icon={UserRoundPlus} onClick={() => setIsAdding(true)}>
              Add a person
            </Button>
          )}
        </div>
      )}
      {/* A request can fail after the API has done it. The review itself then says enough. */}
      {take.error && !ownReview && <Alert tone="error">{describeError(take.error)}</Alert>}

      {openReview && (
        <ReviewForm
          key={openReview.id}
          onSubmit={async (scores) => {
            await submit.mutateAsync({ reviewId: openReview.id, ...scores });
            showToast('Review submitted.');
          }}
        />
      )}
      {/* The form shows a refusal itself, unless it went away because the review isn't open. */}
      {submit.error && !ownReview && <Alert tone="error">{describeError(submit.error)}</Alert>}

      {areScoresHidden && (
        <Alert tone="info">
          The {hiddenPart} of others are hidden until you have given yours, so that every review is
          independent.
        </Alert>
      )}
      <ReviewList
        title="Who reviews"
        reviews={reviews.filter(({ status }) => status !== 'void')}
        onMove={isAllowed('move_review') ? setMovedId : undefined}
      />
      <ReviewList
        title="Not counted any more"
        reviews={reviews.filter(({ status }) => status === 'void')}
      />

      {movedReview && (
        <MoveReviewDialog
          applicationId={id}
          review={movedReview}
          onClose={() => setMovedId(undefined)}
        />
      )}
      {isAdding && <AddReviewerDialog applicationId={id} onClose={() => setIsAdding(false)} />}
    </section>
  );
}

interface ReviewListProps extends Pick<ApplicationDetail, 'reviews'> {
  title: string;
  /** Left out if this person can't move any. */
  onMove?: (reviewId: number) => void;
}

function ReviewList({ title, reviews, onMove }: ReviewListProps) {
  const titleId = useId();
  if (reviews.length === 0) return null;

  return (
    <div>
      <SectionLabel as="h3" id={titleId}>
        {title}
      </SectionLabel>
      <ul className={styles.list} aria-labelledby={titleId}>
        {reviews.map((review) => (
          <li key={review.id}>
            <ReviewCard
              review={review}
              onMove={onMove && review.status === 'pending' ? () => onMove(review.id) : undefined}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function describePlan(
  { group, people, openPlaces, submitted }: ReviewPlan,
  finalScore: string | null,
): Description[] {
  const names = people.map(({ name }) => name).join(', ');
  const plan: Description[] = [
    {
      icon: Users,
      label: 'Who can review',
      value: group === 'users' ? names : REVIEW_GROUP_LABELS[group],
    },
  ];
  if (openPlaces > 0) plan.push({ icon: DoorOpen, label: 'Open places', value: openPlaces });
  if (finalScore !== null) {
    plan.push({
      icon: Star,
      label: 'Final score',
      value: submitted === 1 ? finalScore : `${finalScore}, the average of all reviews`,
    });
  }
  return plan;
}
