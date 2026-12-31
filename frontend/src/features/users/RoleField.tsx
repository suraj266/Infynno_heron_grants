import { ROLES, type Role } from '@heron/shared';
import { useId } from 'react';
import type { FieldBinding } from '../../components/useForm';
import { ROLE_LABELS } from '../../lib/labels';
import styles from './RoleField.module.css';

/** What each role is for, in one sentence. */
const ROLE_DESCRIPTIONS: Readonly<Record<Role, string>> = {
  officer: 'Uploads and checks applications, sends them to review, and manages applicants.',
  reviewer: 'Scores the applications that need a review from them, and sees no others.',
  admin:
    'Does everything an Officer can, awards and pays grants, and manages users, rounds, rules and settings.',
};

interface RoleFieldProps extends FieldBinding {
  hint?: string;
}

/** The choice of a role. All of them are in view, so that people can compare what each may do. */
export function RoleField({ name, value, error, hint, onChange }: RoleFieldProps) {
  const id = useId();
  const messageId = `${id}-message`;

  return (
    <fieldset className={styles.field} aria-describedby={messageId}>
      <legend className={styles.legend}>Role</legend>
      <div id={messageId}>
        {hint !== undefined && <p className={styles.hint}>{hint}</p>}
        {error !== undefined && <p className={styles.error}>{error}</p>}
      </div>
      {ROLES.map((role) => (
        <label key={role} className={styles.option}>
          <input
            type="radio"
            className={styles.radio}
            name={name}
            value={role}
            checked={role === value}
            onChange={() => onChange(role)}
            aria-labelledby={`${id}-${role}`}
            aria-describedby={`${id}-${role}-description`}
          />
          <span>
            <span className={styles.name} id={`${id}-${role}`}>
              {ROLE_LABELS[role]}
            </span>
            <span className={styles.description} id={`${id}-${role}-description`}>
              {ROLE_DESCRIPTIONS[role]}
            </span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}
