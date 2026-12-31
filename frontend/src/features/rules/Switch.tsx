import styles from './Switch.module.css';

interface SwitchProps {
  /** What it turns on and off, for screen readers. The word beside it only says how it is now. */
  label: string;
  isOn: boolean;
  onChange: (isOn: boolean) => void;
}

/** Turns something on or off at once, without a button to save. */
export function Switch({ label, isOn, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      className={styles.switch}
      aria-checked={isOn}
      aria-label={label}
      onClick={() => onChange(!isOn)}
    >
      <span className={styles.track} />
      <span className={styles.word}>{isOn ? 'On' : 'Off'}</span>
    </button>
  );
}
