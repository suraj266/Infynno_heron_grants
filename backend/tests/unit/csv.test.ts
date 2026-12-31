import { describe, expect, it } from 'vitest';
import { toCsvLine } from '../../src/infrastructure/csv.js';

describe('toCsvLine', () => {
  it('separates values with commas and ends the line as Excel does', () => {
    expect(toCsvLine([12, 'Reading buddies', null, '7.50'])).toBe('12,Reading buddies,,7.50\r\n');
  });

  it('puts quotes around what would otherwise end the value too early', () => {
    expect(toCsvLine(['Books, pens', 'The "big" one', 'Two\nlines'])).toBe(
      '"Books, pens","The ""big"" one","Two\nlines"\r\n',
    );
  });

  it.each(['=1+1', '+44 20 7946 0000', '-2', '@SUM(A1)', '\t=1+1'])(
    'makes %j plain text, so that no spreadsheet runs it as a formula',
    (text) => {
      expect(toCsvLine([text])).toBe(`'${text}\r\n`);
    },
  );

  it('does both for a formula that needs quotes', () => {
    expect(toCsvLine(['=HYPERLINK("http://x.example", "Prize")'])).toBe(
      `"'=HYPERLINK(""http://x.example"", ""Prize"")"\r\n`,
    );
    expect(toCsvLine(['\r=1+1'])).toBe(`"'\r=1+1"\r\n`);
  });
});
