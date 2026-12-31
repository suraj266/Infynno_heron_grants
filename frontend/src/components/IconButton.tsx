import type { LucideIcon } from 'lucide-react';
import type { ComponentProps } from 'react';
import styles from './IconButton.module.css';
import { Spinner } from './Spinner';

interface IconButtonProps extends Pick<ComponentProps<'button'>, 'onClick' | 'ref'> {
  icon: LucideIcon;
  /** What it does. Read out, and shown when the pointer rests on the button. */
  label: string;
  /** While true, clicks are ignored. */
  isBusy?: boolean;
  /** Can't be used now, such as "Move up" on the first item. */
  isDisabled?: boolean;
}

/** A round button with only an icon, for actions that people know by their sign. */
export function IconButton({
  icon: Icon,
  label,
  isBusy = false,
  isDisabled = false,
  onClick,
  ...rest
}: IconButtonProps) {
  const ignoresClicks = isBusy || isDisabled;

  return (
    <button
      {...rest}
      type="button"
      className={styles.button}
      aria-label={label}
      title={label}
      // Not `disabled`, which would drop keyboard focus when it happens after a click.
      aria-disabled={ignoresClicks || undefined}
      aria-busy={isBusy || undefined}
      onClick={ignoresClicks ? undefined : onClick}
    >
      {isBusy ? <Spinner /> : <Icon />}
    </button>
  );
}
