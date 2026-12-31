import { expect, it } from 'vitest';
import { createMemoryLog } from '../support/memory-log.js';

it('writes JSON with the level, the time and the copy that wrote it', () => {
  const log = createMemoryLog();
  log.logger.info({ port: 3000 }, 'Started');
  expect(log.entries()).toEqual([
    {
      level: 'info',
      time: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/) as string,
      instance: 'test',
      port: 3000,
      msg: 'Started',
    },
  ]);
});

it.each([
  'password',
  'passwordHash',
  'password_hash',
  'cookie',
  'set-cookie',
  'authorization',
  'iban',
  'token',
  'secret',
])('hides %s wherever it is in an entry', (name) => {
  const log = createMemoryLog();
  const secret = { [name]: 'hidden-value' };
  log.logger.info({ ...secret, body: { ...secret, user: secret }, list: [{ item: secret }] });
  const [line] = log.entries().map((entry) => JSON.stringify(entry));
  expect(line).not.toContain('hidden-value');
  expect(line?.split('[Redacted]')).toHaveLength(5);
});

it('describes an error and its cause', () => {
  const log = createMemoryLog();
  const cause = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED', port: 1 });
  log.logger.error({ err: new Error('Could not save', { cause }) }, 'Failed');
  const [entry] = log.entries();
  expect(entry?.err).toEqual({
    type: 'Error',
    message: 'Could not save',
    stack: expect.stringMatching(/^Error: Could not save\n.*logger\.test\.ts/) as string,
    cause: {
      type: 'Error',
      message: 'connect ECONNREFUSED',
      code: 'ECONNREFUSED',
      stack: expect.stringContaining('logger.test.ts') as string,
    },
  });
});

it.each([
  {
    code: 'ER_DUP_ENTRY',
    errno: 1062,
    sqlState: '23000',
    sqlMessage: "Duplicate entry 'jane@example.org' for key 'users.uq_users_email'",
    logged: "Duplicate entry for key 'users.uq_users_email'",
  },
  {
    // MySQL doesn't escape the value, so it can look like the end of the message.
    code: 'ER_DUP_ENTRY',
    errno: 1062,
    sqlState: '23000',
    sqlMessage: "Duplicate entry 'x' for key 'jane@example.org' for key 'users.uq_users_email'",
    logged: "Duplicate entry for key 'users.uq_users_email'",
  },
  {
    code: 'ER_TRUNCATED_WRONG_VALUE',
    errno: 1292,
    sqlState: '22007',
    sqlMessage: "Incorrect date value: 'x\n    at jane@example.org' for column 'born' at row 1",
    logged: 'MySQL refused the statement',
  },
])('describes "$sqlMessage" without its values', ({ logged, ...error }) => {
  const log = createMemoryLog();
  const sql = "INSERT INTO users (email) VALUES ('jane@example.org')";
  log.logger.error({ err: Object.assign(new Error(error.sqlMessage), error, { sql }) }, 'Failed');
  const [entry] = log.entries();
  expect(entry?.err).toEqual({
    type: 'Error',
    message: logged,
    code: error.code,
    errno: error.errno,
    sqlState: error.sqlState,
    stack: expect.stringContaining('logger.test.ts') as string,
  });
  expect(JSON.stringify(entry)).not.toContain('jane');
});
