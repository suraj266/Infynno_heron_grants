/** Checks for international bank account numbers (ISO 13616). */

/** Removes the spaces people type for readability, and uses capitals. */
export function normaliseIban(text: string): string {
  return text.replaceAll(/\s/g, '').toUpperCase();
}

/**
 * Whether the two check digits fit the rest, which catches almost every typing mistake. Expects
 * the result of `normaliseIban`.
 */
export function isValidIban(iban: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  // The country and check digits go to the end, and letters count as 10 to 35.
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const character of rearranged) {
    const value = Number.parseInt(character, 36);
    // The whole number would have about 60 digits, so the remainder is worked out step by step.
    remainder = (remainder * (value > 9 ? 100 : 10) + value) % 97;
  }
  return remainder === 1;
}
