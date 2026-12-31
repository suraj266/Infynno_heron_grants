/**
 * Money is always a whole number of minor units, such as pence, so that it is exact everywhere
 * (docs/decisions/003-ids-and-money.md). Only this file turns it into text and back.
 */

const MINOR_PER_MAJOR = 100;

/** One billion pounds. Far above any grant, and low enough that no total can become inexact. */
export const MAX_AMOUNT_MINOR = 1_000_000_000 * MINOR_PER_MAJOR;

/** An amount for people to read: 2400000 and "GBP" become "£24,000.00". */
export function formatMoney(minor: number, currency: string): string {
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(
    minor / MINOR_PER_MAJOR,
  );
}

/** An amount as someone would type it, for a form field: 2400000 becomes "24000.00". */
export function toAmountText(minor: number): string {
  const major = Math.floor(minor / MINOR_PER_MAJOR);
  return `${major}.${String(minor % MINOR_PER_MAJOR).padStart(2, '0')}`;
}

/**
 * Reads an amount that someone typed, such as "24,000", "24 000.50" or "24000". Returns undefined
 * if it isn't one. It never goes through a decimal number, which couldn't hold every amount.
 */
export function parseAmount(text: string): number | undefined {
  // Commas and spaces are only accepted between groups of three digits. "24,50" could mean
  // 24.50 or a mistake, and guessing with money is worse than asking again.
  const match = /^(\d{1,3}(?:[, ]\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return undefined;
  const [, major = '', minor = ''] = match;
  const amount =
    Number(major.replaceAll(/[, ]/g, '')) * MINOR_PER_MAJOR + Number(minor.padEnd(2, '0'));
  return amount <= MAX_AMOUNT_MINOR ? amount : undefined;
}
