import { createHash, randomBytes } from 'node:crypto';

/** A new secret for one session: 256 random bits, which can't be guessed. */
export function createSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/**
 * What the database stores instead of the token, so a copy of the database can't be used to sign
 * in. A fast hash is enough here, because a random token can't be guessed like a password.
 */
export function hashSessionToken(token: string): Buffer {
  return createHash('sha256').update(token).digest();
}
