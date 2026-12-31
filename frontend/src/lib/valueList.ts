/** A field of a form holds one text. These turn several values into one, and back. */

/** Commas already have a meaning in amounts, such as "24,000". */
const SEPARATOR = ';';

/** The values of a field that holds several, such as "5,000; 10,000". */
export function splitList(text: string): string[] {
  return text
    .split(SEPARATOR)
    .map((value) => value.trim())
    .filter((value) => value !== '');
}

/** Several values as the text of one field. */
export function joinList(values: readonly (string | number)[]): string {
  return values.join(`${SEPARATOR} `);
}
