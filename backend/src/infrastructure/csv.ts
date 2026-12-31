/** Writes CSV files that Excel and other programs open without asking (docs/06-security.md). */

/** Goes in front of a file. Without this mark, Excel doesn't read it as UTF-8. */
export const BYTE_ORDER_MARK = '\uFEFF';

/** What a value in a CSV file can be. Null is an empty one. */
export type CsvValue = string | number | null;

/** A spreadsheet runs a text that starts with one of these as a formula. */
const FORMULA_START = /^[=+\-@\t\r]/;

/** What would end the value too early, unless it stands in quotes. */
const NEEDS_QUOTES = /[",\r\n]/;

/** One line of a file, with its line end. */
export function toCsvLine(values: readonly CsvValue[]): string {
  return `${values.map(toCsvCell).join(',')}\r\n`;
}

function toCsvCell(value: CsvValue): string {
  if (value === null) return '';
  // Our own numbers can be negative, but no number is a formula.
  if (typeof value === 'number') return String(value);
  // The apostrophe tells a spreadsheet that the rest is only text.
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
