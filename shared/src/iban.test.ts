import { describe, expect, it } from 'vitest';
import { isValidIban, normaliseIban } from './iban.js';

describe('isValidIban', () => {
  // The published examples of each country, which belong to nobody.
  it.each([
    'GB29 NWBK 6016 1331 9268 19',
    'DE89 3704 0044 0532 0130 00',
    'NO93 8601 1117 947',
    'MT84 MALT 0110 0001 2345 MTLC AST0 01S',
    'gb29nwbk60161331926819',
  ])('accepts %s', (iban) => {
    expect(isValidIban(normaliseIban(iban))).toBe(true);
  });

  it.each([
    ['a wrong digit', 'GB29NWBK60161331926818'],
    ['two swapped digits', 'GB29NWBK60161331926891'],
    ['a missing digit', 'GB29NWBK6016133192681'],
    ['no country', '29NWBK60161331926819'],
    ['other characters', 'GB29-NWBK-60161331926819'],
    ['nothing', ''],
  ])('refuses %s', (_case, iban) => {
    expect(isValidIban(iban)).toBe(false);
  });
});
