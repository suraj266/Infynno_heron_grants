import { MAX_CRITERION_SCORE } from '@heron/shared';
import { useId } from 'react';
import type { FieldBinding } from '../../components/useForm';
import styles from './ScoreField.module.css';

const SCORES = Array.from({ length: MAX_CRITERION_SCORE + 1 }, (_, score) => String(score));

interface ScoreFieldProps extends FieldBinding {
  label: string;
  hint: string;
}

/**
 * The choice of a whole number from 0 to 10. All of them are in view, so it takes one click.
 *
 * They are ordinary radio buttons that look like a row of numbers: Tab goes to the row, and the
 * arrow keys choose, also from 0 straight to 10.
 */
export function ScoreField({ label, name, value, error, hint, onChange }: ScoreFieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;

  return (
    <fieldset
      role="radiogroup"
      className={styles.field}
      aria-invalid={error === undefined ? undefined : true}
      aria-describedby={error === undefined ? hintId : `${errorId} ${hintId}`}
      // So that the form can move focus here when the score is missing.
      tabIndex={-1}
    >
      <legend className={styles.legend}>{label}</legend>
      <p id={hintId} className={styles.hint}>
        {hint}
      </p>
      {error !== undefined && (
        <p id={errorId} className={styles.error}>
          {error}
        </p>
      )}
      <div className={styles.scores}>
        {SCORES.map((score) => (
          <label key={score} className={styles.score}>
            <input
              type="radio"
              className={styles.radio}
              name={name}
              value={score}
              checked={score === value}
              onChange={() => onChange(score)}
            />
            {score}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
