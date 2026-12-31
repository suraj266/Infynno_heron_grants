import type { DatabaseConfig } from '../../../src/config.js';

/** Where the tests find MySQL, Redis, S3 and Mailpit. The defaults are the development containers. */
const {
  TEST_DATABASE_HOST = '127.0.0.1',
  TEST_DATABASE_PORT = '33061',
  TEST_DATABASE_USER = 'root',
  TEST_DATABASE_PASSWORD = 'dev-only',
  TEST_DATABASE_NAME = 'heron_test',
  TEST_REDIS_URL = 'redis://127.0.0.1:63791',
  TEST_S3_ENDPOINT = 'http://127.0.0.1:45661',
  TEST_SMTP_URL = 'smtp://127.0.0.1:11025',
  TEST_MAILPIT_URL = 'http://127.0.0.1:18025',
} = process.env;

const TEST_SUFFIX = '_test';

/** The Redis that the tests use. They write only under a prefix of their own. */
export const redisUrl = TEST_REDIS_URL;

/** The stand-in for S3 that the storage tests use. Other tests keep files in memory. */
export const s3Endpoint = TEST_S3_ENDPOINT;

/** The email catcher that the test of the mailer uses, and where it shows what arrived. */
export const smtpUrl = TEST_SMTP_URL;
export const mailpitUrl = TEST_MAILPIT_URL;

/** Nothing listens on this port, so connecting is refused at once. */
export const CLOSED_PORT = 1;

/**
 * The database shared by most test files. For a test that needs one of its own, `purpose` makes
 * the name different: `heron_test` becomes `heron_jobs_test`.
 */
export function testDatabaseConfig(purpose?: string): DatabaseConfig {
  // The tests drop their databases, so this name must never be a real one.
  if (!TEST_DATABASE_NAME.endsWith(TEST_SUFFIX)) {
    throw new Error(`TEST_DATABASE_NAME must end in ${TEST_SUFFIX}, but is ${TEST_DATABASE_NAME}`);
  }
  const baseName = TEST_DATABASE_NAME.slice(0, -TEST_SUFFIX.length);
  return {
    host: TEST_DATABASE_HOST,
    port: Number(TEST_DATABASE_PORT),
    name: purpose ? `${baseName}_${purpose}${TEST_SUFFIX}` : TEST_DATABASE_NAME,
    user: TEST_DATABASE_USER,
    password: TEST_DATABASE_PASSWORD,
    poolSize: 10,
    caFile: undefined,
  };
}
