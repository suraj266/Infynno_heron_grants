import { describe, expect, it } from 'vitest';
import { createEncryption } from '../../src/infrastructure/encryption.js';

const OLD_KEY = { id: 'old', key: Buffer.alloc(32, 'o') };
const NEW_KEY = { id: 'new', key: Buffer.alloc(32, 'n') };
const TEXT = 'Zoë’s secret';
const CONTEXT = 'letter:7';

const encryption = createEncryption([OLD_KEY]);

describe('an encrypted text', () => {
  it('can be read again and names its key', () => {
    const encrypted = encryption.encrypt(TEXT, CONTEXT);
    expect(encrypted.keyId).toBe('old');
    expect(encryption.decrypt(encrypted, CONTEXT)).toBe(TEXT);
  });

  it('does not contain the text', () => {
    expect(encryption.encrypt(TEXT, CONTEXT).data.includes(TEXT)).toBe(false);
  });

  it('is different each time, so equal values cannot be recognised', () => {
    const [first, second] = [encryption.encrypt(TEXT, CONTEXT), encryption.encrypt(TEXT, CONTEXT)];
    expect(first.data.equals(second.data)).toBe(false);
  });

  it('cannot be read in another context', () => {
    const encrypted = encryption.encrypt(TEXT, CONTEXT);
    expect(() => encryption.decrypt(encrypted, 'letter:8')).toThrow();
  });

  it('cannot be read after any byte was changed', () => {
    const { data, keyId } = encryption.encrypt(TEXT, CONTEXT);
    for (const index of data.keys()) {
      const changed = Buffer.from(data);
      changed.writeUInt8(changed.readUInt8(index) ^ 1, index);
      expect(() => encryption.decrypt({ data: changed, keyId }, CONTEXT)).toThrow();
    }
  });

  it('cannot be read after being cut short', () => {
    const { data, keyId } = encryption.encrypt(TEXT, CONTEXT);
    for (let length = 0; length < data.length; length += 1) {
      const cut = data.subarray(0, length);
      expect(() => encryption.decrypt({ data: cut, keyId }, CONTEXT)).toThrow();
    }
  });
});

describe('replacing the key', () => {
  it('encrypts with the first key and still reads what the others encrypted', () => {
    const rotated = createEncryption([NEW_KEY, OLD_KEY]);
    expect(rotated.decrypt(encryption.encrypt(TEXT, CONTEXT), CONTEXT)).toBe(TEXT);
    expect(rotated.encrypt(TEXT, CONTEXT).keyId).toBe('new');
  });

  it('names the key that is missing', () => {
    const withoutOldKey = createEncryption([NEW_KEY]);
    expect(() => withoutOldKey.decrypt(encryption.encrypt(TEXT, CONTEXT), CONTEXT)).toThrow(
      'the key "old"',
    );
  });

  it('needs at least one key', () => {
    expect(() => createEncryption([])).toThrow('at least one key');
  });
});
