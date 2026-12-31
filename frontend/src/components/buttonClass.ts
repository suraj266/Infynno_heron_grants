import styles from './Button.module.css';

/** What a button and a link that looks like one have in common. */
export interface ButtonLook {
  /** Use one primary button for the main action of a page or dialog. */
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
  size?: 'medium' | 'small';
}

/** The class for something that looks like a button. */
export function buttonClass({ variant = 'primary', size = 'medium' }: ButtonLook): string {
  return `${styles.button} ${styles[variant]} ${styles[size]}`;
}
