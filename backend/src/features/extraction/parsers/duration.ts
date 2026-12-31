import { findDates, type FoundDate } from './date.js';
import type { FoundValue } from './found-value.js';

/** The same limit as for a person who types it (`updateApplicationSchema`). */
const MAX_MONTHS = 600;

const SMALL_NUMBERS =
  `one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen
  seventeen eighteen nineteen`.split(/\s+/);
const TENS = 'twenty thirty forty fifty sixty'.split(' ');

const WORD_NUMBER = `(?:${TENS.join('|')})(?:[ -](?:${SMALL_NUMBERS.slice(0, 9).join('|')}))?|${SMALL_NUMBERS.join('|')}|an?`;
const UNIT = 'months?|mths?|mos?|years?|yrs?|weeks?|wks?|days?';

/** "18 months", "eighteen (18) months", "a 12-month", "1½ years", "two and a half years". */
const DURATION = new RegExp(
  [
    String.raw`(?<![\w.,/])(?<number>\d+(?:[.,]\d+)?|(?:${WORD_NUMBER})\b)`,
    String.raw`(?:\s*\([\w -]+\))?`,
    String.raw`(?<half>\s*½|\s+and\s+a\s+half)?`,
    String.raw`[\s-]*(?<unit>${UNIT})\b`,
  ].join(''),
  'gi',
);

/** Between the parts of "2 years and 6 months". */
const JOINS_PARTS = /^[\s,]*(?:and\s+)?$/i;

/** Before the second number of "12 to 18 months". */
const LOWER_END_OF_RANGE = /\d\s*(?:-|–|—|to|or)\s*$/i;

const MONTHS_PER_DAY = 12 / 365.25;

/** By the first letter of the unit. */
const MONTHS_PER_UNIT = new Map([
  ['m', 1],
  ['y', 12],
  ['w', 7 * MONTHS_PER_DAY],
  ['d', MONTHS_PER_DAY],
]);

const APPROXIMATE = 0.75;
const NO_UNIT = 0.7;
const RANGE = 0.6;
const FROM_DATES = 0.75;

/** One number with its unit. */
interface DurationPart {
  months: number;
  isYears: boolean;
  isExact: boolean;
  index: number;
  text: string;
}

/**
 * Finds the duration in the text behind a label. The label can hold the unit, as in
 * "Duration (months)", and the text can also give the first and last day.
 */
export function findDuration(
  text: string,
  label: string,
  isMonthFirst = false,
): FoundValue<number> | undefined {
  const [start, end] = findDates(text, isMonthFirst);
  return (
    findDurations(text)[0] ??
    (start && end && monthsBetween(start, end)) ??
    findPlainNumber(text, label)
  );
}

/** Finds every duration in a text, in months. */
export function findDurations(text: string): FoundValue<number>[] {
  const parts = findParts(text);
  const durations: FoundValue<number>[] = [];
  for (let position = 0; position < parts.length; position += 1) {
    const first = parts[position];
    if (!first) break;
    const second = parts[position + 1];
    const end = first.index + first.text.length;
    const isPair =
      second !== undefined &&
      first.isYears &&
      !second.isYears &&
      JOINS_PARTS.test(text.slice(end, second.index));
    if (isPair) position += 1;

    const months = first.months + (isPair ? second.months : 0);
    const lastPart = isPair ? second : first;
    const duration = toMonths(months, first.isExact && lastPart.isExact);
    if (!duration) continue;
    const isRange = LOWER_END_OF_RANGE.test(text.slice(0, first.index));
    durations.push({
      ...duration,
      ...(isRange && {
        certainty: RANGE,
        warning: 'The PDF gives a range, and this is its upper end.',
      }),
      index: first.index,
      text: text.slice(first.index, lastPart.index + lastPart.text.length),
    });
  }
  return durations;
}

/** The months from the first day to the last, both included. */
export function monthsBetween(start: FoundDate, end: FoundDate): FoundValue<number> | undefined {
  const [first, last] = [new Date(start.value), new Date(end.value)];
  // "to June 2027" means until the end of June.
  if (end.isMonthOnly) last.setUTCMonth(last.getUTCMonth() + 1);
  else last.setUTCDate(last.getUTCDate() + 1);
  const months = Math.round(((last.getTime() - first.getTime()) / 86_400_000) * MONTHS_PER_DAY);
  if (months < 1 || months > MAX_MONTHS) return undefined;
  // That a date gives only its month doesn't matter here, but any other doubt does.
  const certainties = [start, end].map((date) => (date.isMonthOnly ? 1 : date.certainty));
  return {
    value: months,
    certainty: FROM_DATES * Math.min(...certainties),
    warning: 'Worked out from the start and end date.',
    index: start.index,
    text: `${start.text} – ${end.text}`,
  };
}

function findParts(text: string): DurationPart[] {
  return [...text.matchAll(DURATION)].map((match) => {
    const { number = '', half, unit = '' } = match.groups ?? {};
    const kind = unit.charAt(0).toLowerCase();
    const count = readNumber(number) + (half ? 0.5 : 0);
    const months = count * (MONTHS_PER_UNIT.get(kind) ?? 0);
    return {
      months,
      isYears: kind === 'y',
      isExact: Number.isInteger(months),
      index: match.index,
      text: match[0],
    };
  });
}

function toMonths(
  months: number,
  isExact: boolean,
): Pick<FoundValue<number>, 'value' | 'certainty' | 'warning'> | undefined {
  const value = Math.round(months);
  if (value < 1 || value > MAX_MONTHS) return undefined;
  return isExact
    ? { value, certainty: 1, warning: null }
    : { value, certainty: APPROXIMATE, warning: 'Rounded to whole months.' };
}

/** "18" alone, when the label says "months", or says nothing: the brief asks for months. */
function findPlainNumber(text: string, label: string): FoundValue<number> | undefined {
  const match = /^\s*(\d{1,3}(?:\.\d+)?)\s*$/.exec(text);
  if (!match) return undefined;
  const unit = /\b(month|year|week)s?\b/i.exec(label)?.[1];
  const [duration] = findDurations(`${match[1]} ${unit ?? 'months'}`);
  if (!duration) return undefined;
  if (unit) return { ...duration, text: match[0].trim() };
  return {
    ...duration,
    certainty: NO_UNIT,
    warning: 'The PDF gives no unit, so this was read as months.',
    text: match[0].trim(),
  };
}

function readNumber(text: string): number {
  if (/^\d/.test(text)) return Number(text.replace(',', '.'));
  if (/^an?$/i.test(text)) return 1;
  const [first = '', second = ''] = text.toLowerCase().split(/[ -]/);
  const tens = TENS.indexOf(first);
  // Without tens, the whole number is the first word.
  if (tens === -1) return SMALL_NUMBERS.indexOf(first) + 1;
  return (tens + 2) * 10 + SMALL_NUMBERS.indexOf(second) + 1;
}
