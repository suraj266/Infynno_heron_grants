import { CloudAlert, RotateCw } from 'lucide-react';
import { describeError } from '../api/errors';
import { Button } from './Button';
import { EmptyState } from './EmptyState';

interface LoadingFailedProps {
  error: Error;
  onRetry: () => void;
}

/** Takes the place of something that couldn't be loaded, while the rest of the page stays usable. */
export function LoadingFailed({ error, onRetry }: LoadingFailedProps) {
  return (
    <div role="alert">
      <EmptyState
        icon={CloudAlert}
        action={
          <Button variant="secondary" icon={RotateCw} onClick={onRetry}>
            Try again
          </Button>
        }
      >
        {describeError(error)}
      </EmptyState>
    </div>
  );
}
