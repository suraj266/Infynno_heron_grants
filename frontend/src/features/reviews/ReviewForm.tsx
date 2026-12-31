import {
  CRITERION_WEIGHTS,
  formatReviewScore,
  REVIEW_CRITERIA,
  reviewScoreInTenths,
  submitReviewSchema,
  type ReviewCriterion,
  type SubmitReviewInput,
} from '@heron/shared';
import { useId, useState } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Form } from '../../components/Form';
import { useForm } from '../../components/useForm';
import { CRITERION_LABELS } from '../../lib/labels';
import styles from './ReviewForm.module.css';
import { ScoreField } from './ScoreField';

/** The chosen score for each criterion, as text. Empty until one is chosen. */
type ChosenScores = Record<ReviewCriterion, string>;

const NO_SCORES: ChosenScores = { impact: '', feasibility: '', valueForMoney: '' };

interface ReviewFormProps {
  /** Has to reject if the scores aren't accepted. The form then keeps them and says why. */
  onSubmit: (scores: SubmitReviewInput) => Promise<unknown>;
}

/** Where a reviewer gives their scores. It asks before sending them, because that is final. */
export function ReviewForm({ onSubmit }: ReviewFormProps) {
  const titleId = useId();
  const [isAsking, setIsAsking] = useState(false);
  const form = useForm({
    initialValues: NO_SCORES,
    schema: submitReviewSchema,
    toBody: toScores,
    onSubmit,
  });
  // Undefined until all three are chosen.
  const { data: scores } = submitReviewSchema.safeParse(toScores(form.values));
  const weightedScore = scores && formatReviewScore(reviewScoreInTenths(scores));

  /** With a score missing there is nothing to confirm yet, and the form points at it. */
  function askFirst(): Promise<void> {
    if (!scores) return form.submit();
    setIsAsking(true);
    return Promise.resolve();
  }

  return (
    <section className={styles.review} aria-labelledby={titleId}>
      <div>
        <h3 id={titleId} className={styles.title}>
          Your review
        </h3>
        <p className={styles.explanation}>
          Choose a whole number from 0, the lowest, to 10, the highest.
        </p>
      </div>
      <Form form={{ ...form, submit: askFirst }} submitLabel="Submit review" busyLabel="Submitting">
        {REVIEW_CRITERIA.map((criterion) => (
          <ScoreField
            key={criterion}
            {...form.field(criterion)}
            label={CRITERION_LABELS[criterion]}
            hint={`Counts for ${CRITERION_WEIGHTS[criterion] * 10}% of the score.`}
          />
        ))}
        <output className={styles.result}>
          {weightedScore === undefined ? (
            'Choose all three to see the weighted score.'
          ) : (
            <>
              Weighted score: <strong className={styles.score}>{weightedScore}</strong>
            </>
          )}
        </output>
      </Form>

      {/* Outside the form, which shows it when the API refuses the scores. */}
      {isAsking && (
        <ConfirmDialog
          title="Submit your review?"
          confirmLabel="Submit review"
          busyLabel="Submitting"
          variant="primary"
          onConfirm={form.submit}
          onClose={() => setIsAsking(false)}
        >
          Your weighted score is {weightedScore}. Once submitted, a review can&apos;t be changed.
        </ConfirmDialog>
      )}
    </section>
  );
}

function toScores(chosen: ChosenScores): Record<ReviewCriterion, number | undefined> {
  // An empty text would become 0, which is a score.
  const toScore = (text: string) => (text === '' ? undefined : Number(text));
  return {
    impact: toScore(chosen.impact),
    feasibility: toScore(chosen.feasibility),
    valueForMoney: toScore(chosen.valueForMoney),
  };
}
