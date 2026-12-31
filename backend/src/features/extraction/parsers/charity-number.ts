import type { FoundValue } from './found-value.js';

/**
 * England and Wales: six or seven digits, with a number behind it for a linked charity. Scotland:
 * SC012345. Northern Ireland: NIC100123. Behind other digits, it is the end of a phone number.
 */
const CHARITY_NUMBER =
  /(?<![\w£€$,/-]|\d[. ])(?:(SC)[ -]?(0\d{5})|(NIC)[ -]?(1\d{5})|(\d{6,7}(?:-\d{1,2})?))(?![\w/-]|[.,]\d)/gi;

/** Anything else that looks like a registration, such as "CHY 12345" in Ireland. */
const OTHER_REGISTRATION = /^\s*((?:[A-Z]{1,4}[ -]?)?\d[\d-]{3,11})\s*(?:$|[(,;.])/i;

const UNUSUAL = 0.6;

/** Finds the charity number in the text behind a label. */
export function findCharityNumber(text: string): FoundValue<string> | undefined {
  const [usual] = findCharityNumbers(text);
  if (usual) return usual;
  const match = OTHER_REGISTRATION.exec(text);
  if (!match?.[1]) return undefined;
  return {
    value: match[1].toUpperCase(),
    certainty: UNUSUAL,
    warning: "This doesn't look like a UK charity number.",
    index: match.index,
    text: match[1],
  };
}

/** Finds everything in a text that is written like a UK charity number. */
export function findCharityNumbers(text: string): FoundValue<string>[] {
  return [...text.matchAll(CHARITY_NUMBER)].map((match) => {
    const [whole, ...parts] = match;
    return {
      value: parts.filter(Boolean).join('').toUpperCase(),
      certainty: 1,
      warning: null,
      index: match.index,
      text: whole,
    };
  });
}
