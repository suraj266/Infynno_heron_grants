import { createHash, randomBytes } from 'node:crypto';

/** Tells people, and tools that look for leaked secrets, what this text is. */
const KEY_START = 'hg_';

/** Enough to tell the keys of one organisation apart, and far too little to guess the rest. */
const PREFIX_LENGTH = 10;

/** A new key: 256 random bits, which can't be guessed. */
export function createSecretKey(): string {
  return KEY_START + randomBytes(32).toString('base64url');
}

/** The part of a key that people may see later on. */
export function prefixOf(key: string): string {
  return key.slice(0, PREFIX_LENGTH);
}

/**
 * What the database stores instead of the key, so a copy of the database can't be used to call the
 * API. A fast hash is enough here, because a random key can't be guessed like a password.
 */
export function hashSecretKey(key: string): Buffer {
  return createHash('sha256').update(key).digest();
}
