import { CURRENCIES, MAX_AMOUNT_MINOR, type Currency } from '@heron/shared';
import type { FoundValue } from './found-value.js';

/** The dollar sign alone doesn't say which country's dollar it is. */
const DOLLARS: readonly Currency[] = ['USD', 'AUD', 'CAD', 'NZD'];

/** How currencies are written, besides their codes. In lower case. */
const CURRENCY_NAMES = new Map<string, readonly Currency[]>([
  ...CURRENCIES.map((code) => [code.toLowerCase(), [code]] as const),
  ['£', ['GBP']],
  ['pounds', ['GBP']],
  ['€', ['EUR']],
  ['euro', ['EUR']],
  ['euros', ['EUR']],
  ['$', DOLLARS],
  ['dollars', DOLLARS],
  ['us$', ['USD']],
  ['a$', ['AUD']],
  ['au$', ['AUD']],
  ['c$', ['CAD']],
  ['ca$', ['CAD']],
  ['nz$', ['NZD']],
  ['₹', ['INR']],
  ['rs', ['INR']],
  ['rupees', ['INR']],
  ['r', ['ZAR']],
  ['rand', ['ZAR']],
  ['francs', ['CHF']],
  ['kr', ['DKK', 'NOK', 'SEK']],
  ['kroner', ['DKK', 'NOK']],
  ['kronor', ['SEK']],
]);

const SYMBOL = String.raw`(?:\b(?:US|AU?|CA?|NZ))?\$|[£€₹]`;
const CODE = CURRENCIES.join('|');
const NAME = `${CODE}|pounds|euros?|dollars|rupees|rand|francs|kr|kroner|kronor`;

/**
 * 24,000.00 and 2,40,000 (India), 18.500,00, 18 500,00 or 24000.00. Groups must be complete, so
 * that "24,0000" is no amount at all, instead of a wrong one.
 */
const NUMBER = [
  String.raw`\d{1,3}(?:,\d{2,3})*,\d{3}(?:\.\d{1,2})?`,
  String.raw`\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?`,
  String.raw`\d{1,3}(?:[ ']\d{3})+(?:[.,]\d{1,2})?`,
  String.raw`\d+(?:[.,]\d{1,2})?`,
].join('|');

const AMOUNT = new RegExp(
  [
    String.raw`(?:(?<before>${SYMBOL}|\b(?:${CODE}|Rs|kr|R(?=\s?\d)))[.)]?\s?)?`,
    String.raw`(?<![\d.,])(?<number>${NUMBER})(?!\d|[.,]\d)`,
    String.raw`(?:(?<short>k|m)\b|\s?(?<long>thousand|million)\b)?`,
    String.raw`(?:\s?(?<after>(?:${SYMBOL})(?!\s?\d)|(?:${NAME})\b))?`,
  ].join(''),
  'gi',
);

const CURRENCY_IN_LABEL = new RegExp(String.raw`${SYMBOL}|\b(?:${NAME})\b`, 'i');

/** What may stand around an amount without a currency. With anything else, it is just a number. */
const BEFORE_PLAIN_NUMBER =
  /^(?:up to|approx(?:imately)?|about|around|circa|c\.|max(?:imum)?|total|of|[\s.:=-])*$/i;
const AFTER_PLAIN_NUMBER = /^\s*(?:$|[(,;.]|\/-|(?:per|a|over|for|in|only|total)\b)/i;

/** 2,000 is a common amount for a small grant, but 2027 is a year. */
const YEAR = /^20[1-4]\d$/;

const PART_OF_TOTAL =
  /^\s*(?:(?:\/|per|a|each|every)\s*(?:year|annum|month|week)\b|p\.\s?a\b|pa\b|annually|yearly|monthly)/i;

const NO_CURRENCY = 0.9;
const OTHER_CURRENCY = 0.7;
const SEVERAL_AMOUNTS = 0.8;
const NOT_THE_TOTAL = 0.7;

/** An amount as the text gives it. */
export interface Amount {
  minor: number;
  /** The currency as the PDF writes it, such as "€", if it does. */
  sign: string | undefined;
  index: number;
  text: string;
}

/**
 * Finds the amount in the text behind a label. The label can hold the currency too, as in
 * "Amount requested (€)". An amount in another currency than the round's is not converted, because
 * that would change what the applicant asked for (docs/01-requirements.md, choice 1).
 */
export function findRequestedAmount(
  text: string,
  label: string,
  roundCurrency: string,
): FoundValue<number> | undefined {
  const amounts = findAmounts(text);
  const withCurrency = amounts.filter(({ sign }) => sign);
  const amount = withCurrency[0] ?? amounts.find((plain) => isPlainAmount(text, plain));
  if (!amount || isList(text, withCurrency)) return undefined;

  const sign = amount.sign ?? CURRENCY_IN_LABEL.exec(label)?.[0];
  const found = assessAmount(text, { ...amount, sign }, roundCurrency);
  if (new Set(withCurrency.map(({ minor }) => minor)).size <= 1) return found;
  const warnings = [found.warning, 'The PDF gives more than one amount here.'];
  return {
    ...found,
    certainty: found.certainty * SEVERAL_AMOUNTS,
    warning: warnings.filter(Boolean).join(' '),
  };
}

/** How sure one amount is to be what is asked for in total, and what a person should check. */
export function assessAmount(
  text: string,
  amount: Amount,
  roundCurrency: string,
): FoundValue<number> {
  let certainty = 1;
  const warnings: string[] = [];
  if (amount.sign === undefined) {
    certainty *= NO_CURRENCY;
  } else if (!isCurrency(amount.sign, roundCurrency)) {
    certainty *= OTHER_CURRENCY;
    warnings.push(
      `The PDF gives this amount in ${amount.sign}, but the round is in ${roundCurrency}. It was not converted.`,
    );
  }
  if (PART_OF_TOTAL.test(text.slice(amount.index + amount.text.length))) {
    certainty *= NOT_THE_TOTAL;
    warnings.push('This looks like the amount for only a part of the time.');
  }
  return {
    value: amount.minor,
    certainty,
    warning: warnings.join(' ') || null,
    index: amount.index,
    text: amount.text,
  };
}

/** Amounts without a word between them are the rows or columns of a table. We can't tell which. */
function isList(text: string, amounts: readonly Amount[]): boolean {
  return amounts.some((amount, position) => {
    const next = amounts[position + 1];
    if (!next || next.minor === amount.minor) return false;
    return text.slice(amount.index + amount.text.length, next.index).trim() === '';
  });
}

/** Finds every amount in a text, also numbers without a currency. */
export function findAmounts(text: string): Amount[] {
  return [...text.matchAll(AMOUNT)].flatMap((match) => {
    const { number = '', short, long, before, after } = match.groups ?? {};
    const minor = toMinor(number, short ?? long);
    if (minor === undefined) return [];
    // "$35,000 USD": the code says more than the sign.
    return [{ minor, sign: after ?? before, index: match.index, text: match[0] }];
  });
}

/** Whole minor units without floating point, or undefined if no grant could be this amount. */
function toMinor(number: string, multiplierName: string | undefined): number | undefined {
  // Phone numbers begin with a zero, amounts don't.
  if (/^0\d/.test(number)) return undefined;
  const [, major = '', fraction = ''] = /^(.+?)(?:[.,](\d{1,2}))?$/.exec(number) ?? [];
  const digits = Number(major.replaceAll(/\D/g, '') + fraction);
  const minorPerLastDigit = (100 * multiplierOf(multiplierName)) / 10 ** fraction.length;
  const minor = digits * minorPerLastDigit;
  return minor > 0 && minor <= MAX_AMOUNT_MINOR ? minor : undefined;
}

function multiplierOf(name: string | undefined): number {
  if (name === undefined) return 1;
  return /^(?:k|thousand)$/i.test(name) ? 1_000 : 1_000_000;
}

function isPlainAmount(text: string, { index, text: number }: Amount): boolean {
  return (
    !YEAR.test(number.trim()) &&
    BEFORE_PLAIN_NUMBER.test(text.slice(0, index)) &&
    AFTER_PLAIN_NUMBER.test(text.slice(index + number.length))
  );
}

function isCurrency(sign: string, currency: string): boolean {
  const possible = CURRENCY_NAMES.get(sign.toLowerCase()) ?? [];
  return possible.some((code) => code === currency);
}
