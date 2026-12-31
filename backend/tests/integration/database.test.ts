import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { rootCertificates } from 'node:tls';
import { sql } from 'kysely';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { withTransaction } from '../../src/infrastructure/transaction.js';
import { createTestOrganisation, createTestUser } from './support/factories.js';
import { openDatabase } from './support/resources.js';
import { testDatabaseConfig } from './support/settings.js';

let db: Database;

beforeAll(() => {
  db = openDatabase();
});

it('uses UTC, READ COMMITTED and an encrypted connection', async () => {
  const { rows } = await sql`
    SELECT @@session.time_zone AS timezone, @@session.transaction_isolation AS isolation,
      (SELECT variable_value <> '' FROM performance_schema.session_status
        WHERE variable_name = 'Ssl_cipher') AS encrypted`.execute(db);
  expect(rows).toEqual([{ timezone: '+00:00', isolation: 'READ-COMMITTED', encrypted: 1 }]);
});

it('refuses a server whose certificate is not from the given authority', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'heron-ca-'));
  const caFile = path.join(directory, 'ca.pem');
  try {
    // A real authority, but not the one behind the certificate that MySQL made for itself.
    await writeFile(caFile, rootCertificates[0] ?? '');
    const strictDb = openDatabase({ ...testDatabaseConfig(), caFile });
    await expect(sql`SELECT 1`.execute(strictDb)).rejects.toThrow(/certificate/);
  } finally {
    await rm(directory, { recursive: true });
  }
});

describe('values', () => {
  it('keep their exact meaning', async () => {
    const { rows } = await sql`
      SELECT 9007199254740991 AS largest_exact, 9007199254740992 AS too_large,
        CAST('2027-01-11' AS DATE) AS day, CAST('2026-07-01 12:30:00.123' AS DATETIME(3)) AS moment,
        CAST(7.5 AS DECIMAL(4, 2)) AS score, CAST('{"a": [1, true]}' AS JSON) AS json,
        X'00FF' AS bytes`.execute(db);
    expect(rows).toEqual([
      {
        largest_exact: 9007199254740991,
        // As text, because as a number it could be off by one without anyone noticing.
        too_large: '9007199254740992',
        day: '2027-01-11',
        moment: new Date('2026-07-01T12:30:00.123Z'),
        score: '7.50',
        json: { a: [1, true] },
        bytes: Buffer.from([0, 255]),
      },
    ]);
  });

  it('come back as they were written, with booleans as booleans', async () => {
    const organisationId = await createTestOrganisation(db);
    const deletedAt = new Date('2026-03-29T01:30:00.500Z');
    const rule = {
      org_id: organisationId,
      name: 'Large requests',
      match_mode: 'all',
      outcome: 'decline',
      decline_reason: 'Ölçek dışı 🌍',
    } as const;
    const conditions = [{ field: 'amount', operator: 'greater_than', value: 5_000_000 }];
    await db
      .insertInto('review_rules')
      .values([
        { ...rule, position: 1, conditions: JSON.stringify(conditions), enabled: true },
        {
          ...rule,
          position: 2,
          conditions: JSON.stringify(conditions),
          enabled: false,
          deleted_at: deletedAt,
        },
      ])
      .execute();

    const rows = await db
      .selectFrom('review_rules')
      .select(['enabled', 'conditions', 'decline_reason', 'deleted_at'])
      .where('org_id', '=', organisationId)
      .orderBy('position')
      .execute();

    expect(rows).toEqual([
      { enabled: true, conditions, decline_reason: 'Ölçek dışı 🌍', deleted_at: null },
      { enabled: false, conditions, decline_reason: 'Ölçek dışı 🌍', deleted_at: deletedAt },
    ]);
  });
});

it('keeps history entries even if code tries to change them', async () => {
  const user = await createTestUser(db);
  await db
    .insertInto('audit_events')
    .values({
      org_id: user.organisationId,
      actor_type: 'user',
      actor_user_id: user.id,
      action: 'user.updated',
      entity_type: 'user',
      entity_id: user.id,
    })
    .execute();
  const update = withTransaction(db, (tx) =>
    tx
      .updateTable('audit_events')
      .set({ action: 'user.password_changed' })
      .where('org_id', '=', user.organisationId)
      .execute(),
  );
  await expect(update).rejects.toThrow('append-only');
  const removal = withTransaction(db, (tx) =>
    tx.deleteFrom('audit_events').where('org_id', '=', user.organisationId).execute(),
  );
  await expect(removal).rejects.toThrow('append-only');
});
