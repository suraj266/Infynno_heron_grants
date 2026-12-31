/**
 * The only file that reads our settings from environment variables. Everything else receives a
 * `Config`. The PATH is no setting of ours: pdf-text.ts hands it on to the program it starts.
 */
import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

/** Digits only: `Number()` alone would also accept "", "1e3" and "0x10". */
function wholeNumber(min: number, max: number) {
  return z
    .string()
    .refine(
      (text) => /^\d+$/.test(text) && Number(text) >= min && Number(text) <= max,
      `must be a whole number from ${min} to ${max}`,
    )
    .transform(Number);
}

/** A name and 32 random bytes in Base64, such as `2026-12:3q2+7w...`. */
const ENCRYPTION_KEY = /^([\w-]{1,32}):([A-Za-z0-9+/]{43}=)$/;

function encryptionKeys() {
  return z
    .string()
    .refine(
      (text) => text.split(',').every((entry) => ENCRYPTION_KEY.test(entry)),
      'must be name:key, or several separated by commas. A key is 32 bytes in Base64',
    )
    .transform((text) =>
      text.split(',').map((entry) => {
        const [, id = '', key = ''] = ENCRYPTION_KEY.exec(entry) ?? [];
        return { id, key: Buffer.from(key, 'base64') };
      }),
    );
}

/** Every message says what is allowed and never repeats the value, which could be a secret. */
const environmentSchema = z.object({
  NODE_ENV: z.enum(
    ['development', 'test', 'production'],
    'must be development, test or production',
  ),
  PORT: wholeNumber(1, 65_535).default(3000),
  // Sent in a response header and stored with claimed jobs, so it is short and plain.
  INSTANCE_NAME: z
    .string()
    .regex(/^[\w.-]{1,40}$/, 'must be 1 to 40 letters, digits, dots, dashes or underscores'),
  LOG_LEVEL: z.enum(LOG_LEVELS, `must be one of ${LOG_LEVELS.join(', ')}`).default('info'),
  DATABASE_HOST: z.string(),
  DATABASE_PORT: wholeNumber(1, 65_535).default(3306),
  DATABASE_NAME: z.string(),
  DATABASE_USER: z.string(),
  DATABASE_PASSWORD: z.string(),
  DATABASE_POOL_SIZE: wholeNumber(1, 1000).default(10),
  DATABASE_CA_FILE: z.string().optional(),
  S3_BUCKET: z.string(),
  S3_REGION: z.string().default('eu-west-2'),
  S3_ENDPOINT: z
    .url({ protocol: /^https?$/, error: 'must be an http:// or https:// address' })
    .optional(),
  ENCRYPTION_KEYS: encryptionKeys(),
  REDIS_URL: z.url({ protocol: /^rediss?$/, error: 'must be a redis:// or rediss:// address' }),
  SMTP_URL: z.url({ protocol: /^smtps?$/, error: 'must be an smtp:// or smtps:// address' }),
  EMAIL_FROM: z.string(),
  // Without a slash at the end, because paths such as /applications/12 are added to it.
  APP_URL: z
    .url({ protocol: /^https?$/, error: 'must be an http:// or https:// address' })
    .transform((url) => url.replace(/\/+$/, '')),
  WEBHOOK_ALLOWED_HOSTS: z
    .string()
    .default('')
    .transform((text) =>
      text
        .split(',')
        .map((host) => host.trim().toLowerCase())
        .filter((host) => host !== ''),
    ),
  API_REQUESTS_PER_MINUTE: wholeNumber(1, 100_000).default(120),
  COOKIE_SECURE: z
    .enum(['true', 'false'], 'must be true or false')
    .transform((text) => text === 'true'),
  SESSION_HOURS: wholeNumber(1, 720).default(12),
  TRUSTED_PROXY_HOPS: wholeNumber(0, 10).default(1),
});

/** How to reach MySQL. */
export interface DatabaseConfig {
  host: string;
  port: number;
  name: string;
  user: string;
  password: string;
  poolSize: number;
  /**
   * A file with the certificate authority to trust, such as the one AWS publishes for RDS. Given
   * one, we only talk to a server that proves who it is.
   */
  caFile: string | undefined;
}

/** Where uploaded files are kept. */
export interface StorageConfig {
  bucket: string;
  region: string;
  /** Only for a stand-in such as LocalStack. Without it, the files are in Amazon S3. */
  endpoint: string | undefined;
}

/** How emails are sent. */
export interface EmailConfig {
  /** With the user name and password in it, if the server wants them. */
  smtpUrl: string;
  /** Such as `Heron Grants <grants@example.org>`. */
  from: string;
  /** Where people open the app. Emails link to it. */
  appUrl: string;
}

/** A key for encrypting single values. Its id is stored with each value that it encrypted. */
export interface EncryptionKey {
  id: string;
  /** 32 bytes. */
  key: Buffer;
}

/** Every setting that can differ between environments. */
export interface Config {
  environment: 'development' | 'test' | 'production';
  port: number;
  /** Which copy this is, such as `api-1`. */
  instanceName: string;
  logLevel: (typeof LOG_LEVELS)[number];
  database: DatabaseConfig;
  storage: StorageConfig;
  /** The first encrypts new values. The others can still read what they encrypted before. */
  encryptionKeys: readonly EncryptionKey[];
  redisUrl: string;
  email: EmailConfig;
  /**
   * Names that webhooks may be sent to although their address is private, and without HTTPS. For
   * trying them out. Must be empty in production.
   */
  webhookAllowedHosts: readonly string[];
  /** How many requests each API key may make in a minute, over all API copies together. */
  apiRequestsPerMinute: number;
  /** Whether browsers may send the session cookie only over HTTPS. */
  cookieSecure: boolean;
  sessionHours: number;
  /** How many load balancers stand in front, which decides whose address we believe. */
  trustedProxyHops: number;
}

/** The settings are incomplete or wrong. The message lists every problem at once. */
export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

/** Checks the given variables and turns them into a `Config`, or throws a `ConfigError`. */
export function readConfig(environment: NodeJS.ProcessEnv): Config {
  // A setting that .env leaves empty reaches us as an empty text, and means the same as a missing one.
  const given = Object.fromEntries(Object.entries(environment).filter(([, value]) => value !== ''));
  const result = environmentSchema.safeParse(given);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => {
      const name = String(issue.path[0]);
      return given[name] === undefined ? `${name} is missing` : `${name} ${issue.message}`;
    });
    throw new ConfigError(`Check these environment variables:\n  ${problems.join('\n  ')}`);
  }

  const values = result.data;
  return {
    environment: values.NODE_ENV,
    port: values.PORT,
    instanceName: values.INSTANCE_NAME,
    logLevel: values.LOG_LEVEL,
    database: {
      host: values.DATABASE_HOST,
      port: values.DATABASE_PORT,
      name: values.DATABASE_NAME,
      user: values.DATABASE_USER,
      password: values.DATABASE_PASSWORD,
      poolSize: values.DATABASE_POOL_SIZE,
      caFile: values.DATABASE_CA_FILE,
    },
    storage: {
      bucket: values.S3_BUCKET,
      region: values.S3_REGION,
      endpoint: values.S3_ENDPOINT,
    },
    encryptionKeys: values.ENCRYPTION_KEYS,
    redisUrl: values.REDIS_URL,
    email: {
      smtpUrl: values.SMTP_URL,
      from: values.EMAIL_FROM,
      appUrl: values.APP_URL,
    },
    webhookAllowedHosts: values.WEBHOOK_ALLOWED_HOSTS,
    apiRequestsPerMinute: values.API_REQUESTS_PER_MINUTE,
    cookieSecure: values.COOKIE_SECURE,
    sessionHours: values.SESSION_HOURS,
    trustedProxyHops: values.TRUSTED_PROXY_HOPS,
  };
}

/** For entry points: this process's settings. Stops the process if they are incomplete or wrong. */
export function loadConfig(): Config {
  try {
    return readConfig(process.env);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
}
