import { Avatar } from './Avatar';
import styles from './PersonLabel.module.css';

interface PersonLabelProps {
  name: string;
  /** A second line, such as their role or email. */
  detail?: string;
}

/** A person, with their initials to spot them by. */
export function PersonLabel({ name, detail }: PersonLabelProps) {
  return (
    <span className={styles.person}>
      <Avatar name={name} />
      <span className={styles.text}>
        <span className={styles.name}>{name}</span>
        {detail !== undefined && <span className={styles.detail}>{detail}</span>}
      </span>
    </span>
  );
}
