import type { ProcessingFailure } from '@heron/shared';
import { useMutation } from '@tanstack/react-query';
import { RotateCw } from 'lucide-react';
import { describeError } from '../../api/errors';
import { retryFailureMutation } from '../../api/failures';
import { Alert } from '../../components/Alert';
import { Button } from '../../components/Button';
import { useToast } from '../../components/toastContext';
import { describeFailure } from './describeFailure';

interface RetryButtonProps {
  failure: ProcessingFailure;
  /** Called when it runs again, just before it leaves the list. */
  onRetried: () => void;
}

/** Runs one failure again, and says why if that isn't possible. */
export function RetryButton({ failure, onRetried }: RetryButtonProps) {
  const retrying = useMutation(retryFailureMutation);
  const showToast = useToast();

  function retry() {
    retrying.mutate(failure, {
      onSuccess: () => {
        onRetried();
        showToast('It will run again in a moment.');
      },
    });
  }

  return (
    <>
      <Button
        variant="secondary"
        size="small"
        icon={RotateCw}
        isBusy={retrying.isPending}
        busyLabel="Starting"
        onClick={retry}
      >
        Run again <span className="visually-hidden">{describeFailure(failure).title}</span>
      </Button>
      {retrying.isError && <Alert tone="error">{describeError(retrying.error)}</Alert>}
    </>
  );
}
