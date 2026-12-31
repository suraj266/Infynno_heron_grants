import { FileSearch } from 'lucide-react';
import { EmptyState } from '../../components/EmptyState';
import { can, useCurrentUser } from '../auth/currentUser';

interface ApplicationMissingProps {
  /** It was in view until now, so its address can't be wrong. */
  wasOpen: boolean;
}

/**
 * Takes the place of an application that the API doesn't show. It never says whether such an
 * application exists, so this can only name what may have happened.
 */
export function ApplicationMissing({ wasOpen }: ApplicationMissingProps) {
  const seesAll = can(useCurrentUser(), 'applications.view_all');
  return (
    <div role="alert">
      <EmptyState icon={FileSearch}>
        {seesAll ? explainToAll(wasOpen) : explainToReviewer(wasOpen)}
      </EmptyState>
    </div>
  );
}

/** For people who see every application, except those they have a conflict of interest with. */
function explainToAll(wasOpen: boolean): string {
  return wasOpen
    ? "You can't open this application any more. You may have declared a conflict of interest with its applicant."
    : "This application doesn't exist. Its address may have been copied incompletely.";
}

/** Reviewers only see an application while they can review it, or if they have. */
function explainToReviewer(wasOpen: boolean): string {
  return `You can't open this application${wasOpen ? ' any more' : ''}. Others may have taken its last review place, or your review went to someone else.`;
}
