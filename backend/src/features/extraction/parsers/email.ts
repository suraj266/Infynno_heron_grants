import { emailSchema } from '@heron/shared';
import type { FoundValue } from './found-value.js';

/**
 * Finds text that looks like an address. The schema has the final say, as for a typed one. The
 * limit on the first part keeps this quick for a very long text without any "@".
 */
const EMAIL = /(?<![\w.+'%-])[\w.+'%-]{1,64}@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/giu;

/** One of several addresses is a guess, even behind the right label. */
const SEVERAL_ADDRESSES = 0.7;

/** Finds the address in the text behind a label. */
export function findContactEmail(text: string): FoundValue<string> | undefined {
  const [first, ...others] = findEmails(text);
  if (!first || others.every(({ value }) => value === first.value)) return first;
  return {
    ...first,
    certainty: SEVERAL_ADDRESSES,
    warning: 'The PDF gives more than one email address here, and this is the first.',
  };
}

/** Finds every email address in a text. */
export function findEmails(text: string): FoundValue<string>[] {
  return [...text.matchAll(EMAIL)].flatMap((match) => {
    const { success, data } = emailSchema.safeParse(match[0]);
    if (!success) return [];
    return { value: data, certainty: 1, warning: null, index: match.index, text: match[0] };
  });
}
