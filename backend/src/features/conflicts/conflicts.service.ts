import type {
  Conflict,
  DeclareConflictInput,
  NamedRecord,
  SearchApplicantNamesInput,
} from '@heron/shared';
import { invalidFields } from '../../errors.js';
import type { Database } from '../../infrastructure/database.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { hasApplicant } from '../applicants/applicants.repository.js';
import { recordAudit } from '../audit/record-audit.js';
import type { UserActor } from '../auth/permissions.js';
import { lockOrganisationForShare } from '../organisations/organisations.repository.js';
import { releaseReviews } from '../reviews/release-reviews.js';
import { COUNTING_STATUSES } from '../reviews/reviews.repository.js';
import { lockUser } from '../users/users.repository.js';
import {
  deleteConflict,
  findApplicantsWithoutConflict,
  findConflict,
  getConflict,
  insertConflict,
  listConflicts,
} from './conflicts.repository.js';

/** Enough to choose from. Whoever doesn't find the applicant among them types more of the name. */
const MAX_SUGGESTIONS = 20;

/**
 * The applicants that someone can't judge impartially, such as their own employer. People only see
 * and change their own list (docs/04-workflow-and-rules.md).
 */
export interface ConflictsService {
  /** What the caller has declared, sorted by the name of the applicant. */
  list(actor: UserActor): Promise<Conflict[]>;
  /** The names of applicants that the caller could still declare. */
  searchApplicants(actor: UserActor, input: SearchApplicantNamesInput): Promise<NamedRecord[]>;
  /**
   * Hides everything of this applicant from the caller, and voids their reviews of its applications
   * that aren't decided yet. Declaring the same conflict again changes nothing.
   */
  declare(actor: UserActor, input: DeclareConflictInput, requestId: string): Promise<Conflict>;
  /**
   * Shows the applicant's applications to the caller again. Reviews that the conflict made void
   * stay void. Removing one that isn't there is fine, because then nothing is left to do.
   */
  remove(actor: UserActor, applicantId: number, requestId: string): Promise<void>;
}

/** Creates the service for conflicts of interest. */
export function createConflictsService(db: Database): ConflictsService {
  return {
    list({ organisationId, userId }) {
      return listConflicts(db, organisationId, userId);
    },

    searchApplicants({ organisationId, userId }, { search }) {
      return findApplicantsWithoutConflict(db, organisationId, {
        userId,
        search,
        limit: MAX_SUGGESTIONS,
      });
    },

    declare(actor, { applicantId }, requestId) {
      const { organisationId, userId } = actor;
      const key = { userId, applicantId };
      const origin = { actor, requestId };
      return withTransaction(db, async (tx) => {
        await lockOrganisationForShare(tx, organisationId);
        // Whoever gives this person a review locks them as well. So a review is either there
        // already and becomes void below, or it is refused because of the conflict.
        await lockUser(tx, organisationId, userId);

        const existing = await findConflict(tx, organisationId, key);
        if (existing) return existing;
        if (!(await hasApplicant(tx, organisationId, applicantId))) {
          throw invalidFields({ applicantId: 'Choose an applicant from the list' });
        }

        await insertConflict(tx, organisationId, key);
        await recordAudit(tx, {
          ...origin,
          action: 'conflict.declared',
          entityType: 'conflict',
          entityId: userId,
          changes: { applicantId: { from: null, to: applicantId } },
        });
        await releaseReviews(
          tx,
          { reviewerId: userId, applicantId, statuses: COUNTING_STATUSES },
          'conflict',
          origin,
        );
        return getConflict(tx, organisationId, key);
      });
    },

    remove(actor, applicantId, requestId) {
      const { organisationId, userId } = actor;
      return withTransaction(db, async (tx) => {
        await lockOrganisationForShare(tx, organisationId);
        await lockUser(tx, organisationId, userId);
        if (!(await deleteConflict(tx, organisationId, { userId, applicantId }))) return;
        await recordAudit(tx, {
          actor,
          requestId,
          action: 'conflict.removed',
          entityType: 'conflict',
          entityId: userId,
          changes: { applicantId: { from: applicantId, to: null } },
        });
      });
    },
  };
}
