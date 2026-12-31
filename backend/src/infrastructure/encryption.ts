import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { EncryptionKey } from '../config.js';

const ALGORITHM = 'aes-256-gcm';
/** The size that GCM is designed for. */
const IV_BYTES = 12;
const TAG_BYTES = 16;

/** An encrypted text, as it is stored. */
export interface EncryptedText {
  /** The random IV, the tag that reveals any change, and the encrypted text, in this order. */
  data: Buffer;
  /** Which key can decrypt it. */
  keyId: string;
}

/**
 * Encrypts single values that must not be readable in the database or its backups.
 *
 * The context says what the value belongs to, such as one applicant's bank account. It isn't
 * stored, and decrypting only works with the same one. So a value that someone copies to another
 * row is useless there.
 */
export interface Encryption {
  encrypt(text: string, context: string): EncryptedText;
  /** Throws if the key is unknown, the context is another one, or the data was changed. */
  decrypt(encrypted: EncryptedText, context: string): string;
}

/**
 * Encrypts with the first key and decrypts with any of them. To replace a key, put the new one in
 * front and keep the old one for the values that it encrypted.
 */
export function createEncryption(keys: readonly EncryptionKey[]): Encryption {
  const [currentKey] = keys;
  if (!currentKey) throw new Error('Encryption needs at least one key');

  return {
    encrypt(text, context) {
      // Never the same twice: with a repeated IV, GCM no longer protects anything.
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(ALGORITHM, currentKey.key, iv, { authTagLength: TAG_BYTES });
      cipher.setAAD(Buffer.from(context));
      const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
      return { data: Buffer.concat([iv, cipher.getAuthTag(), encrypted]), keyId: currentKey.id };
    },

    decrypt({ data, keyId }, context) {
      const key = keys.find(({ id }) => id === keyId);
      if (!key) throw new Error(`This was encrypted with the key "${keyId}", which we don't have`);

      const iv = data.subarray(0, IV_BYTES);
      const tag = data.subarray(IV_BYTES, IV_BYTES + TAG_BYTES);
      const encrypted = data.subarray(IV_BYTES + TAG_BYTES);
      // Without a fixed length, a tag cut down to a few bytes would be accepted, and those can be
      // guessed.
      const decipher = createDecipheriv(ALGORITHM, key.key, iv, { authTagLength: TAG_BYTES });
      decipher.setAAD(Buffer.from(context));
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    },
  };
}
