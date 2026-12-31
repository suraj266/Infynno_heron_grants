/**
 * Who can review an application (docs/04-workflow-and-rules.md). Lists, pages and changes all ask
 * here, so that nobody is offered a review that they then can't give.
 *
 * The conditions are for queries that read from `applications` under its own name.
 */
import type { NamedRecord, Role } from '@heron/shared';
import { expressionBuilder, type Expression, type SqlBool } from 'kysely';
import type { Database } from '../../infrastructure/database.js';
import type { Tables } from '../../infrastructure/database-tables.js';
import type { Actor } from '../auth/permissions.js';
import { OVERSEEING_ROLES, REVIEWING_ROLES, ROLE_OF_GROUP } from '../users/review-groups.js';

/** Something that is true or not for an application that a query reads. */
export type Condition = Expression<SqlBool>;

/** A person in a query: fixed values for one person, or the columns of a joined user. */
export interface PersonInQuery {
  id: Expression<number>;
  role: Expression<Role>;
}

const eb = expressionBuilder<Tables, 'applications'>();

/** One known person, for the conditions below. */
export function personWith({ userId, role }: { userId: number; role: Role }): PersonInQuery {
  return { id: eb.val(userId), role: eb.val(role) };
}

/** They declared a conflict of interest with the applicant. */
export function hasConflict(person: Pick<PersonInQuery, 'id'>): Condition {
  return eb.exists(
    eb
      .selectFrom('reviewer_conflicts as conflict')
      .select('conflict.user_id')
      .whereRef('conflict.org_id', '=', 'applications.org_id')
      .where('conflict.user_id', '=', person.id)
      .whereRef('conflict.applicant_id', '=', 'applications.applicant_id'),
  );
}

/** They took a place, whether or not they have given their scores. A void review doesn't count. */
export function hasActiveReview(person: Pick<PersonInQuery, 'id'>): Condition {
  return eb.exists(
    eb
      .selectFrom('reviews as own_review')
      .select('own_review.id')
      .whereRef('own_review.org_id', '=', 'applications.org_id')
      .whereRef('own_review.application_id', '=', 'applications.id')
      .where('own_review.active_reviewer_id', '=', person.id),
  );
}

/** They are in the group that the application's reviews come from. */
export function isInReviewGroup(person: PersonInQuery): Condition {
  return eb.or([
    ...(['reviewers', 'admins'] as const).map((group) =>
      eb.and([
        eb('applications.review_group', '=', group),
        eb(person.role, '=', ROLE_OF_GROUP[group]),
      ]),
    ),
    eb.and([
      eb('applications.review_group', '=', 'users'),
      eb(person.role, 'in', REVIEWING_ROLES),
      isNamed(person),
    ]),
  ]);
}

/** They are one of the named users of this application. */
function isNamed(person: Pick<PersonInQuery, 'id'>): Condition {
  return eb.exists(
    eb
      .selectFrom('application_review_users as named')
      .select('named.user_id')
      .whereRef('named.org_id', '=', 'applications.org_id')
      .whereRef('named.application_id', '=', 'applications.id')
      .where('named.user_id', '=', person.id),
  );
}

/**
 * Nothing between them and this application speaks against a review: they didn't send it to
 * review, have no conflict, no other review on it, and none that a conflict made void.
 */
export function isImpartial(person: Pick<PersonInQuery, 'id'>): Condition {
  return eb.and([
    eb('applications.sent_to_review_by', '!=', person.id),
    eb.not(hasConflict(person)),
    eb.not(hasActiveReview(person)),
    eb.not(
      eb.exists(
        eb
          .selectFrom('reviews as earlier_review')
          .select('earlier_review.id')
          .whereRef('earlier_review.org_id', '=', 'applications.org_id')
          .whereRef('earlier_review.application_id', '=', 'applications.id')
          .where('earlier_review.reviewer_id', '=', person.id)
          .where('earlier_review.void_reason', '=', 'conflict'),
      ),
    ),
  ]);
}

/** The application waits for reviews and they could give one, if there is a place. */
export function mayReview(person: PersonInQuery): Condition {
  return eb.and([
    eb('applications.state', '=', 'in_review'),
    isInReviewGroup(person),
    isImpartial(person),
  ]);
}

/**
 * They could still give a review of their own, whether or not a place is open now. Until then,
 * nobody sees the scores of others, not even an Admin.
 */
export function couldStillReview(person: PersonInQuery): Condition {
  return eb.or([mayReview(person), hasPendingReview(person)]);
}

/**
 * They have had the chance to read the scores of others: someone has given a review, and this
 * person sees every application without being asked for a review of this one.
 */
function hasSeenScores(person: PersonInQuery): Condition {
  return eb.and([
    eb(person.role, 'in', OVERSEEING_ROLES),
    eb.exists(
      eb
        .selectFrom('reviews as given_review')
        .select('given_review.id')
        .whereRef('given_review.org_id', '=', 'applications.org_id')
        .whereRef('given_review.application_id', '=', 'applications.id')
        .where('given_review.submitted_at', 'is not', null),
    ),
  ]);
}

/** They took a place and haven't given their scores yet. */
export function hasPendingReview(person: Pick<PersonInQuery, 'id'>): Condition {
  return eb.exists(
    eb
      .selectFrom('reviews as pending_review')
      .select('pending_review.id')
      .whereRef('pending_review.org_id', '=', 'applications.org_id')
      .whereRef('pending_review.application_id', '=', 'applications.id')
      .where('pending_review.reviewer_id', '=', person.id)
      .where('pending_review.status', '=', 'pending'),
  );
}

/** They could take a place right now. The open place comes first, because it is quick to check. */
export function canTakePlace(person: PersonInQuery): Condition {
  return eb.and([hasOpenPlace(), mayReview(person)]);
}

function hasOpenPlace(): Condition {
  return eb('applications.active_reviews', '<', eb.ref('applications.required_reviews'));
}

/** Whether one of the conditions above is true for an application. False if it doesn't exist. */
export async function meetsCondition(
  db: Database,
  organisationId: number,
  applicationId: number,
  condition: Condition,
): Promise<boolean> {
  const row = await db
    .selectFrom('applications')
    .select('applications.id')
    .where('applications.org_id', '=', organisationId)
    .where('applications.id', '=', applicationId)
    .where(condition)
    .executeTakeFirst();
  return row !== undefined;
}

/**
 * Whether the reviews of others are kept from this actor. Never from a partner system, which can't
 * give one itself.
 */
export async function areReviewsHidden(
  db: Database,
  actor: Actor,
  applicationId: number,
): Promise<boolean> {
  if (actor.type !== 'user') return false;
  const condition = couldStillReview(personWith(actor));
  return meetsCondition(db, actor.organisationId, applicationId, condition);
}

/** Everyone who could take a place on this application, or take over a review. Sorted by name. */
export function findAvailableReviewers(
  db: Database,
  organisationId: number,
  applicationId: number,
): Promise<NamedRecord[]> {
  return selectReviewers(db, organisationId, applicationId, (person) => mayReview(person));
}

/**
 * Everyone who could review this application if they were added to its named users. Empty if its
 * reviews come from another group.
 */
export function findAddableReviewers(
  db: Database,
  organisationId: number,
  applicationId: number,
): Promise<NamedRecord[]> {
  return selectReviewers(db, organisationId, applicationId, (person) =>
    eb.and([
      eb('applications.state', '=', 'in_review'),
      eb('applications.review_group', '=', 'users'),
      eb.not(isNamed(person)),
      isImpartial(person),
      eb.not(hasSeenScores(person)),
    ]),
  );
}

function selectReviewers(
  db: Database,
  organisationId: number,
  applicationId: number,
  condition: (person: PersonInQuery) => Condition,
): Promise<NamedRecord[]> {
  const users = expressionBuilder<Tables, 'users' | 'roles'>();
  return db
    .selectFrom('applications')
    .innerJoin('users', 'users.org_id', 'applications.org_id')
    .innerJoin('roles', (join) =>
      join.onRef('roles.org_id', '=', 'users.org_id').onRef('roles.id', '=', 'users.role_id'),
    )
    .select(['users.id', 'users.name'])
    .where('applications.org_id', '=', organisationId)
    .where('applications.id', '=', applicationId)
    .where('users.deactivated_at', 'is', null)
    .where('roles.code', 'in', REVIEWING_ROLES)
    .where(condition({ id: users.ref('users.id'), role: users.ref('roles.code') }))
    .orderBy('users.name')
    .orderBy('users.id')
    .execute();
}
