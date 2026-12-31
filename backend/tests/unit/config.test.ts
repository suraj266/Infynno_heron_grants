import { describe, expect, it } from 'vitest';
import { ConfigError, readConfig } from '../../src/config.js';

const NEW_KEY = Buffer.alloc(32, 'n');
const OLD_KEY = Buffer.alloc(32, 'o');

const REQUIRED = {
  NODE_ENV: 'production',
  INSTANCE_NAME: 'api-1',
  DATABASE_HOST: 'mysql',
  DATABASE_NAME: 'heron',
  DATABASE_USER: 'heron',
  DATABASE_PASSWORD: 'p4ssw0rd',
  S3_BUCKET: 'heron-files',
  ENCRYPTION_KEYS: `2026-12:${NEW_KEY.toString('base64')}`,
  REDIS_URL: 'redis://redis:6379',
  SMTP_URL: 'smtp://mail:1025',
  EMAIL_FROM: 'Heron Grants <no-reply@heron.example>',
  APP_URL: 'https://grants.example.org/',
  COOKIE_SECURE: 'true',
};

function problemsWith(environment: NodeJS.ProcessEnv): string {
  try {
    readConfig(environment);
  } catch (error) {
    if (error instanceof ConfigError) return error.message;
    throw error;
  }
  throw new Error('The settings were accepted');
}

it('fills in the optional settings', () => {
  expect(readConfig(REQUIRED)).toEqual({
    environment: 'production',
    port: 3000,
    instanceName: 'api-1',
    logLevel: 'info',
    database: {
      host: 'mysql',
      port: 3306,
      name: 'heron',
      user: 'heron',
      password: 'p4ssw0rd',
      poolSize: 10,
      caFile: undefined,
    },
    storage: { bucket: 'heron-files', region: 'eu-west-2', endpoint: undefined },
    encryptionKeys: [{ id: '2026-12', key: NEW_KEY }],
    redisUrl: 'redis://redis:6379',
    email: {
      smtpUrl: 'smtp://mail:1025',
      from: 'Heron Grants <no-reply@heron.example>',
      appUrl: 'https://grants.example.org',
    },
    webhookAllowedHosts: [],
    apiRequestsPerMinute: 120,
    cookieSecure: true,
    sessionHours: 12,
    trustedProxyHops: 1,
  });
});

it('uses the settings that are given', () => {
  const config = readConfig({
    ...REQUIRED,
    PORT: '8080',
    COOKIE_SECURE: 'false',
    TRUSTED_PROXY_HOPS: '0',
  });
  expect(config).toMatchObject({ port: 8080, cookieSecure: false, trustedProxyHops: 0 });
});

it('reads the names that webhooks may be sent to', () => {
  const { webhookAllowedHosts } = readConfig({
    ...REQUIRED,
    WEBHOOK_ALLOWED_HOSTS: 'host.docker.internal, Webhook-Receiver,',
  });
  expect(webhookAllowedHosts).toEqual(['host.docker.internal', 'webhook-receiver']);
});

it('reads several encryption keys, with the current one first', () => {
  const ENCRYPTION_KEYS = `new:${NEW_KEY.toString('base64')},old:${OLD_KEY.toString('base64')}`;
  expect(readConfig({ ...REQUIRED, ENCRYPTION_KEYS }).encryptionKeys).toEqual([
    { id: 'new', key: NEW_KEY },
    { id: 'old', key: OLD_KEY },
  ]);
});

describe('a wrong setting', () => {
  it('is reported together with all others', () => {
    const environment = {
      ...REQUIRED,
      PORT: '0',
      DATABASE_HOST: undefined,
      DATABASE_NAME: '',
      COOKIE_SECURE: undefined,
    };
    expect(problemsWith(environment)).toBe(
      [
        'Check these environment variables:',
        '  PORT must be a whole number from 1 to 65535',
        '  DATABASE_HOST is missing',
        '  DATABASE_NAME is missing',
        '  COOKIE_SECURE is missing',
      ].join('\n'),
    );
  });

  it.each([
    ['NODE_ENV', 'staging'],
    ['PORT', '3e3'],
    ['PORT', '65536'],
    ['INSTANCE_NAME', 'api 1\r\nX-Injected: yes'],
    ['LOG_LEVEL', 'loud'],
    ['REDIS_URL', 'cache.internal'],
    ['REDIS_URL', 'https://redis:6379'],
    ['COOKIE_SECURE', 'yes'],
    ['SESSION_HOURS', '-1'],
  ])('is refused without repeating its value: %s=%j', (name, value) => {
    const message = problemsWith({ ...REQUIRED, [name]: value });
    expect(message).toContain(`${name} must be`);
    expect(message.replaceAll(name, '')).not.toContain(value);
  });
});
