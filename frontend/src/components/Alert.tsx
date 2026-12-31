import { CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './Alert.module.css';
import { toneClass, type Tone } from './tones';

interface AlertProps {
  tone: 'error' | 'warning' | 'success' | 'info';
  /** Lets a field refer to this message. */
  id?: string;
  children: ReactNode;
}

const LOOKS: Readonly<Record<AlertProps['tone'], { tone: Tone; icon: LucideIcon }>> = {
  error: { tone: 'red', icon: CircleAlert },
  warning: { tone: 'amber', icon: TriangleAlert },
  success: { tone: 'green', icon: CircleCheck },
  info: { tone: 'blue', icon: Info },
};

/**
 * A message about the page or form it is in.
 *
 * Errors are announced as soon as they appear. Put other tones inside an element with
 * `role="status"` that is already on the page if they need announcing too.
 */
export function Alert({ tone, id, children }: AlertProps) {
  const { tone: colour, icon: Icon } = LOOKS[tone];
  return (
    <div
      id={id}
      className={`${styles.alert} ${toneClass(colour)}`}
      role={tone === 'error' ? 'alert' : undefined}
    >
      <Icon className={styles.icon} />
      <div className={styles.message}>{children}</div>
    </div>
  );
}
