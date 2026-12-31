/**
 * Reads values from running text, such as a letter, where no label announces them. A value only
 * counts if the words in front of it say what it is. "Each session costs £50" is no request.
 */
import { assessAmount, findAmounts } from './parsers/amount.js';
import { findCharityNumbers } from './parsers/charity-number.js';
import { findDates } from './parsers/date.js';
import { findDurations } from './parsers/duration.js';
import { findEmails } from './parsers/email.js';
import type { FoundValue } from './parsers/found-value.js';
import { findName, findTitle } from './parsers/plain-text.js';
import { toReading, type Reading } from './scoring.js';

/** The words around the value fit, but it isn't the answer to a question in a form. */
const FROM_SENTENCE = 0.5;
/** "Registered charity" is as good as a label, wherever it stands. */
const AFTER_CHARITY = 0.75;
const ONE_OF_SEVERAL_EMAILS = 0.3;

/** How far in front of a value we look for words that explain it. */
const REACH = 80;

const ASKS_FOR_MONEY = /\b(?:request|ask|apply|applied|seek|bid|grant of|funding of|award of)/i;
const STARTS = /\b(?:start|begin|commenc|launch|run from)/i;
const LASTS =
  /\b(?:will|would|work|project|programme|pilot|funding|grant)\b.*\b(?:lasts?|runs?|takes?|for|over)\b/i;
/** "Our last project started on 4 September 2025", but not "It was approved and will start on" */
const IS_OVER =
  /\b(?:started|began|launched|commenced|lasted|ran|took|was|were|had)\b(?!.*\b(?:will|would|to)\b)/i;
/** "We have worked here for 10 years" and "over the last 2 years" are not about the project. */
const IS_HISTORY = /\b(?:have|has|since|aged?)\b|\b(?:past|previous|the last|our last)\s*$/i;

/**
 * Words that begin with a capital letter, and the small ones between them. The limit, and looking
 * only at the beginning of a word, keep this quick for a text with nothing but capitals.
 */
const PROPER_NAME = String.raw`(?<!\p{L})\p{Lu}[\p{L}\p{N}'&-]*(?: (?:(?:of|the|and|for|in|to|&) ){0,3}\p{Lu}[\p{L}\p{N}'&-]*){1,9}`;
const APPLICANT_IN_SENTENCE = [
  new RegExp(String.raw`\bon behalf of (?:the )?(${PROPER_NAME})`, 'u'),
  new RegExp(String.raw`\b[Ww]e are (?:the )?(${PROPER_NAME})`, 'u'),
  new RegExp(
    String.raw`(${PROPER_NAME})(?: is an? (?:\p{L}+ ){0,2}|,? \(?(?:a )?[Rr]egistered )charity\b`,
    'u',
  ),
];
const TITLE_IN_SENTENCE = [
  /\b(?:called|titled|entitled|named|project),? "([^"\n]{3,300})"/u,
  /\b(?:called|titled|entitled|named),? '([^\n]{3,300}?)'(?!\p{L})/u,
  new RegExp(String.raw`\b[Pp]roject,? (?:called|titled|entitled|named),? (${PROPER_NAME})`, 'u'),
];

/** Amounts that the text asks for. */
export function readAmounts(text: string, roundCurrency: string): Reading<number>[] {
  return findAmounts(text)
    .filter(({ sign, index }) => sign && ASKS_FOR_MONEY.test(wordsBefore(text, index)))
    .map((amount) => toReading(assessAmount(text, amount, roundCurrency), FROM_SENTENCE));
}

/** The dates on which something starts. */
export function readStartDates(text: string, isMonthFirst: boolean): Reading<string>[] {
  return findDates(text, isMonthFirst)
    .filter(({ index }) => {
      const before = wordsBefore(text, index);
      return STARTS.test(before) && !IS_OVER.test(before);
    })
    .map((found) => toReading(found, FROM_SENTENCE));
}

/** How long something will last, and not how long something has existed. */
export function readDurations(text: string): Reading<number>[] {
  return findDurations(text)
    .filter(({ index }) => {
      const before = wordsBefore(text, index);
      return LASTS.test(before) && !IS_OVER.test(before) && !IS_HISTORY.test(before);
    })
    .map((found) => toReading(found, FROM_SENTENCE));
}

/** Numbers that the text calls a charity number. */
export function readCharityNumbers(text: string): Reading<string>[] {
  return findCharityNumbers(text)
    .filter(({ index }) => /\bcharit/i.test(wordsBefore(text, index)))
    .map((found) => toReading(found, AFTER_CHARITY));
}

/** An address explains itself. But of several, we can't know which one is for this application. */
export function readEmails(text: string): Reading<string>[] {
  const emails = findEmails(text);
  const [first] = emails;
  if (!first) return [];
  if (emails.every(({ value }) => value === first.value)) return [toReading(first, FROM_SENTENCE)];
  const warning = 'The PDF has several email addresses, and this is the first.';
  return [toReading({ ...first, warning }, ONE_OF_SEVERAL_EMAILS)];
}

/** "I am writing on behalf of Riverside Youth Trust" */
export function readApplicantNames(text: string): Reading<string>[] {
  return readFirstGroup(text, APPLICANT_IN_SENTENCE, findName);
}

/** "for a project called "After-school coding club"" */
export function readTitles(text: string): Reading<string>[] {
  return readFirstGroup(text, TITLE_IN_SENTENCE, findTitle);
}

function readFirstGroup(
  text: string,
  patterns: readonly RegExp[],
  find: (text: string) => FoundValue<string> | undefined,
): Reading<string>[] {
  return patterns
    .flatMap((pattern) => find(pattern.exec(text)?.[1] ?? '') ?? [])
    .map((found) => toReading(found, FROM_SENTENCE));
}

/**
 * What stands in front of a value in the same sentence. A colon ends it like a full stop, but the
 * dot in "no." doesn't.
 */
function wordsBefore(text: string, index: number): string {
  const before = text.slice(Math.max(0, index - REACH), index);
  return /(?:[^.!?:\n]|(?<=\bno)\.)*$/i.exec(before)?.[0] ?? '';
}
