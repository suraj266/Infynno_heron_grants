import { APPLICATION_STATES, type ApplicationState } from '@heron/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ApplicationChange } from '../../src/features/applications/applications.repository.js';
import { changeState, type StateChange } from '../../src/features/applications/change-state.js';
import type { Database } from '../../src/infrastructure/database.js';
import { withTransaction } from '../../src/infrastructure/transaction.js';
import { createTestApplication, type TestApplication } from './support/application-factories.js';
import { createTestOrganisation } from './support/factories.js';
import { historyOfApplication } from './support/history.js';
import { openDatabase } from './support/resources.js';

let db: Database;
let organisationId: number;

beforeAll(async () => {
  db = openDatabase();
  organisationId = await createTestOrganisation(db);
});

/** Every move in docs/04-workflow-and-rules.md. */
const MOVES: readonly (readonly [ApplicationState, ApplicationState])[] = [
  ['submitted', 'eligibility'],
  ['eligibility', 'in_review'],
  ['eligibility', 'declined'],
  ['in_review', 'scored'],
  ['scored', 'in_review'],
  ['scored', 'awarded'],
  ['scored', 'declined'],
  ['awarded', 'disbursed'],
];

function change(application: TestApplication, stateChange: StateChange): Promise<void> {
  const actor = { type: 'system', organisationId } as const;
  return withTransaction(db, (tx) =>
    changeState(tx, application, stateChange, { actor, requestId: null }),
  );
}

async function readRow({ id }: TestApplication) {
  return db
    .selectFrom('applications')
    .select(['state', 'version', 'final_score'])
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
}

/** What the database wants to be filled in, or emptied, along with the move. */
async function fieldsFor(to: ApplicationState): Promise<ApplicationChange> {
  const example = await createTestApplication(db, organisationId, to);
  return db
    .selectFrom('applications')
    .select([
      'applicant_id as applicantId',
      'sent_to_review_at as sentToReviewAt',
      'sent_to_review_by as sentToReviewBy',
      'required_reviews as requiredReviews',
      'review_group as reviewGroup',
      'priority',
      'active_reviews as activeReviews',
      'final_score as finalScore',
      'awarded_minor as awardedMinor',
      'decline_reason as declineReason',
      'decided_at as decidedAt',
    ])
    .where('id', '=', example.id)
    .executeTakeFirstOrThrow();
}

describe('changeState', () => {
  it.each(MOVES)('moves an application from %s to %s, and writes it down', async (from, to) => {
    const application = await createTestApplication(db, organisationId, from);

    await change(application, { to, fields: await fieldsFor(to) });

    expect(await readRow(application)).toMatchObject({ state: to, version: 2 });
    expect(await historyOfApplication(db, application.id)).toEqual([
      {
        action: 'application.status_changed',
        actor_user_id: null,
        changes: { state: { from, to } },
      },
    ]);
  });

  it.each(APPLICATION_STATES)('refuses every other move from %s', async (from) => {
    const application = await createTestApplication(db, organisationId, from);
    const allowed = MOVES.filter(([start]) => start === from).map(([, end]) => end);

    for (const to of APPLICATION_STATES.filter((state) => !allowed.includes(state))) {
      await expect(change(application, { to })).rejects.toMatchObject({
        kind: 'conflict',
        code: 'wrong_state',
      });
    }

    expect(await readRow(application)).toMatchObject({ state: from, version: 1 });
    expect(await historyOfApplication(db, application.id)).toEqual([]);
  });

  it('saves the other fields and the history of the move together with it', async () => {
    const application = await createTestApplication(db, organisationId, 'in_review');

    await change(application, {
      to: 'scored',
      fields: { finalScore: '8.25' },
      changes: { finalScore: { from: null, to: '8.25' } },
    });

    expect(await readRow(application)).toEqual({
      state: 'scored',
      version: 2,
      final_score: '8.25',
    });
    expect((await historyOfApplication(db, application.id))[0]?.changes).toEqual({
      state: { from: 'in_review', to: 'scored' },
      finalScore: { from: null, to: '8.25' },
    });
  });
});
