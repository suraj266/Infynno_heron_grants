import { REVIEW_CRITERIA, type Review, type ReviewStatus } from '@heron/shared';
import { ArrowRightLeft } from 'lucide-react';
import { Button } from '../../components/Button';
import { Chip } from '../../components/Chip';
import { PersonLabel } from '../../components/PersonLabel';
import type { Tone } from '../../components/tones';
import { formatDateTime } from '../../lib/dates';
import { CRITERION_LABELS, REVIEW_STATUS_LABELS, VOID_REASON_LABELS } from '../../lib/labels';
import { useCurrentUser } from '../auth/currentUser';
import styles from './ReviewCard.module.css';

const STATUS_TONES: Readonly<Record<ReviewStatus, Tone>> = {
  pending: 'amber',
  submitted: 'green',
  void: 'neutral',
};

interface ReviewCardProps {
  review: Review;
  /** Left out if it can't be moved, or not by this person. */
  onMove?: () => void;
}

/** One review: whose it is, how far it is, and its scores if this person may see them. */
export function ReviewCard({ review, onMove }: ReviewCardProps) {
  const { reviewer, status, scores, score } = review;
  const user = useCurrentUser();

  return (
    <div className={styles.card} data-void={status === 'void'}>
      <div className={styles.heading}>
        <PersonLabel name={reviewer.name} detail={describeProgress(review, user.timezone)} />
        <span className={styles.chips}>
          {reviewer.id === user.id && <Chip isOutlined>You</Chip>}
          <Chip tone={STATUS_TONES[status]}>{REVIEW_STATUS_LABELS[status]}</Chip>
        </span>
      </div>
      {scores && (
        <dl className={styles.scores}>
          {REVIEW_CRITERIA.map((criterion) => (
            <div key={criterion}>
              <dt className={styles.label}>{CRITERION_LABELS[criterion]}</dt>
              <dd className={styles.score}>{scores[criterion]}</dd>
            </div>
          ))}
          <div>
            <dt className={styles.label}>Weighted score</dt>
            <dd className={`${styles.score} ${styles.weighted}`}>{score}</dd>
          </div>
        </dl>
      )}
      {onMove && (
        <div>
          <Button variant="secondary" size="small" icon={ArrowRightLeft} onClick={onMove}>
            Move to… <span className="visually-hidden">(review of {reviewer.name})</span>
          </Button>
        </div>
      )}
    </div>
  );
}

/** The last thing that happened to it. For one that doesn't count any more, that is the reason. */
function describeProgress({ takenAt, submittedAt, voided }: Review, timezone: string): string {
  if (voided) return `${VOID_REASON_LABELS[voided.reason]}, ${formatDateTime(voided.at, timezone)}`;
  return submittedAt === null
    ? `Took a place on ${formatDateTime(takenAt, timezone)}`
    : `Submitted on ${formatDateTime(submittedAt, timezone)}`;
}
