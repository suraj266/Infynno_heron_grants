import { EARLIEST_YEAR, LATEST_YEAR } from '@heron/shared';
import type { FoundValue } from './found-value.js';

/** A date in a text. */
export interface FoundDate extends FoundValue<string> {
  /** The text gives only the month, so the value is its first day. */
  isMonthOnly: boolean;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DAY = String.raw`(?<!\d)(\d{1,2})(?:st|nd|rd|th)?`;

const DAY_OR_MONTH_FIRST = 0.7;
const MONTH_ONLY = 0.65;
const SHORT_YEAR = 0.9;

interface DateParts {
  year: number;
  month: number;
  /** Left out if the text gives only the month. */
  day?: number;
  /** In 03/04/2027 both numbers could be the month. */
  isUnclear?: boolean;
  certainty?: number;
}

/** One way to write a date. */
interface DateFormat {
  pattern: RegExp;
  read: (...groups: string[]) => DateParts;
}

const NUMERIC_DATE = /(?<![\d/.-])(\d{1,2})\s?([/.-])\s?(\d{1,2})\s?\2\s?(\d{4}|\d{2})(?![\d/])/g;

/** From the most to the least specific: "11 January 2027" must not be read as "January 2027". */
const FORMATS: readonly DateFormat[] = [
  {
    // The start of "11 January to 30 June 2027" has its year at the end.
    pattern: new RegExp(
      String.raw`(?:${DAY}\s+)?\b${MONTH}\s*(?:-|–|—|to|until|till)\s*(?=(?:${DAY}\s+)?${MONTH}\s+(\d{4})(?!\d))`,
      'gi',
    ),
    read: (day, month, _endDay, endMonth, endYear) => {
      const runsIntoNextYear = monthNumber(month) > monthNumber(endMonth);
      const year = Number(endYear) - (runsIntoNextYear ? 1 : 0);
      return { year, month: monthNumber(month), day: day ? Number(day) : undefined };
    },
  },
  {
    pattern: /(?<!\d)(\d{4})([-/.])(\d{1,2})\2(\d{1,2})(?!\d)/g,
    read: (year, _separator, month, day) => ({
      year: Number(year),
      month: Number(month),
      day: Number(day),
    }),
  },
  {
    pattern: new RegExp(
      String.raw`${DAY}(?:\s+of)?[\s-]+${MONTH}\b[.,]?[\s-]+'?(\d{4}|\d{2})(?!\d)`,
      'gi',
    ),
    read: (day, month, year) => ({
      ...readYear(year),
      month: monthNumber(month),
      day: Number(day),
    }),
  },
  {
    pattern: new RegExp(
      String.raw`\b${MONTH}\b\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,\s*|\s+)(\d{4})(?!\d)`,
      'gi',
    ),
    read: (month, day, year) => ({
      year: Number(year),
      month: monthNumber(month),
      day: Number(day),
    }),
  },
  {
    pattern: NUMERIC_DATE,
    read: readNumericDate,
  },
  {
    pattern: new RegExp(String.raw`\b${MONTH}\b[.,]?[\s-]+(\d{4})(?!\d)`, 'gi'),
    read: (month, year) => ({ year: Number(year), month: monthNumber(month) }),
  },
  {
    pattern: /(?<![\d/.-])(\d{1,2})\/(\d{4})(?!\d)/g,
    read: (month, year) => ({ year: Number(year), month: Number(month) }),
  },
];

/**
 * Whether the dates in a document begin with the month, as in the United States. A date such as
 * 04/13/2027 shows it, and then 04/12/2028 in the same document is in April too.
 */
export function beginsWithMonth(text: string): boolean {
  const dates = [...text.matchAll(NUMERIC_DATE)].map(([, a, , b]) => [Number(a), Number(b)]);
  return dates.some(([a = 0, b = 0]) => a <= 12 && b > 12) && !dates.some(([a = 0]) => a > 12);
}

/** Finds every date in a text, in order. A day that doesn't exist, like 31 February, is none. */
export function findDates(text: string, isMonthFirst = false): FoundDate[] {
  const found: FoundDate[] = [];
  let unread = text;
  for (const { pattern, read } of FORMATS) {
    for (const match of unread.matchAll(pattern)) {
      const parts = read(...match.slice(1));
      // Also when it isn't a real date: from "31 February 2027", nothing else should be read.
      unread =
        unread.slice(0, match.index) +
        ' '.repeat(match[0].length) +
        unread.slice(match.index + match[0].length);
      const { month, day = 1, isUnclear } = parts;
      const date = toDate(isUnclear && isMonthFirst ? { ...parts, month: day, day: month } : parts);
      if (!date) continue;
      const foundDate = { ...date, index: match.index, text: match[0].trim() };
      found.push(isUnclear ? doubtOrder(foundDate, isMonthFirst) : foundDate);
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

function doubtOrder(date: FoundDate, isMonthFirst: boolean): FoundDate {
  const order = isMonthFirst ? 'month' : 'day';
  return {
    ...date,
    certainty: date.certainty * DAY_OR_MONTH_FIRST,
    warning: `"${date.text}" was read with the ${order} first. Check that this is right.`,
  };
}

function toDate({
  year,
  month,
  day,
  certainty = 1,
}: DateParts): Omit<FoundDate, 'index' | 'text'> | undefined {
  if (year < EARLIEST_YEAR || year > LATEST_YEAR) return undefined;
  const date = new Date(Date.UTC(year, month - 1, day ?? 1));
  // JavaScript turns 31 February into 3 March instead of refusing it.
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== (day ?? 1)) return undefined;
  const value = date.toISOString().slice(0, 10);
  if (day === undefined) {
    return {
      value,
      certainty: certainty * MONTH_ONLY,
      warning: 'The PDF gives only the month, so this is its first day.',
      isMonthOnly: true,
    };
  }
  return { value, certainty, warning: null, isMonthOnly: false };
}

/** 20/01/2027. If both numbers could be the month, the day comes first, as in most countries. */
function readNumericDate(first = '', separator = '', second = '', yearText = ''): DateParts {
  const [a, b] = [Number(first), Number(second)];
  const year = readYear(yearText);
  if (a <= 12 && b > 12) return { ...year, month: a, day: b };
  // Nobody writes the month first with dots, and in 03/03/2027 it makes no difference.
  const isUnclear = separator !== '.' && a <= 12 && a !== b;
  return { ...year, month: b, day: a, isUnclear };
}

function readYear(text = ''): Pick<DateParts, 'year' | 'certainty'> {
  return text.length === 2
    ? { year: 2000 + Number(text), certainty: SHORT_YEAR }
    : { year: Number(text) };
}

function monthNumber(name = ''): number {
  return MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;
}
