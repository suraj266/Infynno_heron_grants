import type { LucideIcon } from 'lucide-react';
import type { ComponentProps, MouseEvent } from 'react';
import { buttonClass, type ButtonLook } from './buttonClass';
import { Spinner } from './Spinner';

interface ButtonProps extends Omit<ComponentProps<'button'>, 'className' | 'disabled'>, ButtonLook {
  icon?: LucideIcon;
  /** While true, clicks are ignored and `busyLabel` is shown. */
  isBusy?: boolean;
  busyLabel?: string;
  /** Can't be used now, such as "Next" on the last page. */
  isDisabled?: boolean;
}

/** The app's button. It isn't a submit button unless `type` says so. */
export function Button({
  variant,
  size,
  icon: Icon,
  type = 'button',
  isBusy = false,
  busyLabel,
  isDisabled = false,
  children,
  onClick,
  ...rest
}: ButtonProps) {
  const ignoresClicks = isBusy || isDisabled;

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    if (ignoresClicks) event.preventDefault();
    else onClick?.(event);
  }

  return (
    <button
      {...rest}
      type={type}
      className={buttonClass({ variant, size })}
      // Not `disabled`, which would drop keyboard focus when it happens after a click.
      aria-disabled={ignoresClicks || undefined}
      aria-busy={isBusy || undefined}
      onClick={handleClick}
    >
      {isBusy ? <Spinner /> : Icon && <Icon />}
      {isBusy && busyLabel !== undefined ? busyLabel : children}
    </button>
  );
}
