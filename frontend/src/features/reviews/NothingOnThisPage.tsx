import { ClipboardCheck } from 'lucide-react';
import { ButtonLink } from '../../components/ButtonLink';
import { EmptyState } from '../../components/EmptyState';

/** For a later page whose applications left the list while someone was on their way to it. */
export function NothingOnThisPage({ firstPage }: { firstPage: string }) {
  return (
    <EmptyState
      icon={ClipboardCheck}
      action={
        <ButtonLink to={firstPage} variant="secondary">
          Go to the first page
        </ButtonLink>
      }
    >
      There is nothing on this page any more.
    </EmptyState>
  );
}
