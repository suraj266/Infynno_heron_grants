import { useMutation } from '@tanstack/react-query';
import { RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { describeError } from '../api/errors';
import { Button } from './Button';
import styles from './ReloadOffer.module.css';

interface ReloadOfferProps {
  /** Loads what someone else has saved, and shows it. Has to reject if that fails. */
  reload: () => Promise<unknown>;
  /** The button goes away with the message it is in, so focus needs a new place. */
  onReloaded: () => void;
  /** What to know before reloading. */
  children?: ReactNode;
}

/** The way on after a change was refused because someone else was first. Goes inside an `Alert`. */
export function ReloadOffer({ reload, onReloaded, children }: ReloadOfferProps) {
  const reloading = useMutation({ mutationFn: reload, onSuccess: onReloaded });

  return (
    <div className={styles.offer}>
      {children}
      {reloading.isError && <p>{describeError(reloading.error)}</p>}
      <Button
        variant="secondary"
        size="small"
        icon={RotateCw}
        isBusy={reloading.isPending}
        busyLabel="Reloading"
        onClick={() => reloading.mutate()}
      >
        Reload
      </Button>
    </div>
  );
}
