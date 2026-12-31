import { describe, expect, it } from 'vitest';
import { formatMoney, MAX_AMOUNT_MINOR, parseAmount, toAmountText } from './money.js';

describe('formatMoney', () => {
  it('shows the symbol, thousands and two decimals', () => {
    expect(formatMoney(2_400_000, 'GBP')).toBe('£24,000.00');
    expect(formatMoney(5, 'EUR')).toBe('€0.05');
    expect(formatMoney(3_500_050, 'USD')).toBe('US$35,000.50');
  });
});

describe('parseAmount', () => {
  it.each([
    ['24000', 2_400_000],
    ['24,000', 2_400_000],
    ['24 000.5', 2_400_050],
    [' 1,234,567.89 ', 123_456_789],
    ['0.07', 7],
    // As a decimal number, 1.15 × 100 is 114.99999999999999.
    ['1.15', 115],
  ])('reads %j', (text, minor) => {
    expect(parseAmount(text)).toBe(minor);
  });

  it.each(['', 'abc', '-5', '24,50', '1,2345', '1.234', '1e5', '£5', '10000000000'])(
    'refuses %j',
    (text) => {
      expect(parseAmount(text)).toBeUndefined();
    },
  );

  it('reads back what toAmountText writes', () => {
    for (const minor of [0, 7, 100, 2_400_050, MAX_AMOUNT_MINOR]) {
      expect(parseAmount(toAmountText(minor))).toBe(minor);
    }
  });
});
