import { expect, it } from 'vitest';
import { hashPassword, isCorrectPassword } from '../../src/features/auth/password.js';

it('accepts only the password that was hashed', async () => {
  const hash = await hashPassword('correct horse battery');
  expect(await isCorrectPassword('correct horse battery', hash)).toBe(true);
  expect(await isCorrectPassword('Correct horse battery', hash)).toBe(false);
});

it('uses Argon2id with the settings that OWASP recommends, and a new salt each time', async () => {
  const [first, second] = [await hashPassword('same'), await hashPassword('same')];
  expect(first).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  expect(first).not.toBe(second);
});

it('refuses every password for an account that does not exist', async () => {
  expect(await isCorrectPassword('anything', undefined)).toBe(false);
});
