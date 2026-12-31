import type { ReviewPlan } from '@heron/shared';
import { Alert } from '../../components/Alert';
import { ROLE_LABELS } from '../../lib/labels';
import { can, useCurrentUser } from '../auth/currentUser';

interface ReviewerShortageProps {
  reviewPlan: ReviewPlan;
  /** Whether this person can add someone to the application's named people. */
  canAdd: boolean;
}

/**
 * Warns that an application can't get all its reviews, because too few people are left who may
 * give one. Without someone new it would stay in review for ever.
 */
export function ReviewerShortage({ reviewPlan, canAdd }: ReviewerShortageProps) {
  const { group, openPlaces, availablePeople } = reviewPlan;
  const canAddUsers = can(useCurrentUser(), 'users.manage');
  if (openPlaces <= availablePeople) return null;

  let wayOut = 'An Admin can add someone.';
  if (canAdd) wayOut = 'Add a person who can.';
  else if (canAddUsers && group !== 'users') {
    const role = ROLE_LABELS[group === 'admins' ? 'admin' : 'reviewer'];
    wayOut = `Add a user with the role ${role} on the Users page. They can take a place at once.`;
  }
  return (
    <Alert tone="warning">
      Needs {openPlaces === 1 ? '1 more review' : `${openPlaces} more reviews`}, but{' '}
      {describePeople(availablePeople)} can give one. {wayOut}
    </Alert>
  );
}

function describePeople(count: number): string {
  if (count === 0) return 'nobody';
  return count === 1 ? 'only 1 person' : `only ${count} people`;
}
