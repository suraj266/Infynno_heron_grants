/**
 * Who may see an application. Everything that shows one asks here: the list, its page, its
 * document, its history and live updates. So they can never give different answers.
 */
import { expressionBuilder, type Expression, type SqlBool } from 'kysely';
import { recordNotFound } from '../../errors.js';
import type { Database } from '../../infrastructure/database.js';
import type { Tables } from '../../infrastructure/database-tables.js';
import { can, type Actor, type UserActor } from '../auth/permissions.js';
import {
  canTakePlace,
  hasActiveReview,
  hasConflict,
  meetsCondition,
  personWith,
  type PersonInQuery,
} from '../reviews/review-eligibility.js';
import { OVERSEEING_ROLES } from '../users/review-groups.js';

/** The condition for the applications that this actor may see, for a query that reads them. */
export function isVisibleTo(actor: Actor): Expression<SqlBool> {
  const eb = expressionBuilder<Tables, 'applications'>();
  const isOwn = eb('applications.org_id', '=', actor.organisationId);
  return eb.and([isOwn, actor.type === 'user' ? isVisibleToUser(actor) : seesAll(actor)]);
}

/** A conflict of interest hides an application from everyone, also from an Admin. */
function isVisibleToUser(actor: UserActor): Expression<SqlBool> {
  const eb = expressionBuilder<Tables, 'applications'>();
  const person = personWith(actor);
  return eb.and([
    eb.not(hasConflict(person)),
    can(actor, 'applications.view_all')
      ? seesAll(actor)
      : eb.or([canTakePlace(person), hasActiveReview(person)]),
  ]);
}

function seesAll(actor: Actor): Expression<SqlBool> {
  return expressionBuilder<Tables, 'applications'>().lit(can(actor, 'applications.view_all'));
}

/**
 * The same rule for people who are not signed in here, such as the columns of joined users, to find
 * out who else may see an application.
 */
export function isVisibleToPerson(person: PersonInQuery): Expression<SqlBool> {
  const eb = expressionBuilder<Tables, 'applications'>();
  return eb.and([
    eb.not(hasConflict(person)),
    eb.or([eb(person.role, 'in', OVERSEEING_ROLES), canTakePlace(person), hasActiveReview(person)]),
  ]);
}

/** Whether this actor may see one application. False as well if it doesn't exist. */
export function canSeeApplication(
  db: Database,
  actor: Actor,
  applicationId: number,
): Promise<boolean> {
  return meetsCondition(db, actor.organisationId, applicationId, isVisibleTo(actor));
}

/** Whoever may not see an application gets the same answer as for one that doesn't exist. */
export async function requireVisible(
  db: Database,
  actor: Actor,
  applicationId: number,
): Promise<void> {
  if (!(await canSeeApplication(db, actor, applicationId))) throw recordNotFound('application');
}
