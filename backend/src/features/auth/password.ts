import { randomBytes } from 'node:crypto';
import { argon2id, hash, verify, type HashOptions } from 'argon2';

/** The minimum OWASP recommends for Argon2id: 19 MiB of memory, two passes, one thread. */
const HASH_OPTIONS: HashOptions = {
  type: argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

/** Turns a password into the only form of it that we store. */
export function hashPassword(password: string): Promise<string> {
  return hash(password, HASH_OPTIONS);
}

/** Nobody knows this password. It is made at startup, so it always costs the same as a real one. */
const unknownPasswordHash = await hashPassword(randomBytes(32).toString('hex'));

/**
 * Whether the password belongs to the hash. Without a hash the answer is always no, but it takes
 * just as long, so the time doesn't show whether an account exists.
 */
export async function isCorrectPassword(
  password: string,
  passwordHash: string | undefined,
): Promise<boolean> {
  const isMatch = await verify(passwordHash ?? unknownPasswordHash, password);
  return isMatch && passwordHash !== undefined;
}
