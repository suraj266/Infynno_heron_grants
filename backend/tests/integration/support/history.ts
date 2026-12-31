import type { Database } from '../../../src/infrastructure/database.js';

/** Everything that was written to the history of one organisation, oldest first. */
export function historyOfOrganisation(db: Database, organisationId: number) {
  return db
    .selectFrom('audit_events')
    .selectAll()
    .where('org_id', '=', organisationId)
    .orderBy('id')
    .execute();
}

/** The history of one application, oldest first. */
export function historyOfApplication(db: Database, applicationId: number) {
  return db
    .selectFrom('audit_events')
    .select(['action', 'actor_user_id', 'changes'])
    .where('application_id', '=', applicationId)
    .orderBy('id')
    .execute();
}
