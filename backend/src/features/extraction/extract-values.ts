/**
 * Finds the values of an application in the text of its PDF. This needs neither the file nor a
 * database, so every rule can be tested with a few lines of text.
 */
import type { ExtractedValues, Programme } from '@heron/shared';
import { findCandidates, type Candidate } from './find-candidates.js';
import type { LabelledField } from './labels.js';
import { findRequestedAmount } from './parsers/amount.js';
import { findCharityNumber } from './parsers/charity-number.js';
import { beginsWithMonth, findDates } from './parsers/date.js';
import { findDuration, monthsBetween } from './parsers/duration.js';
import { findContactEmail } from './parsers/email.js';
import type { FoundValue } from './parsers/found-value.js';
import { findName, findTitle } from './parsers/plain-text.js';
import { findProgrammeName, suggestProgramme } from './programme.js';
import {
  readAmounts,
  readApplicantNames,
  readCharityNumbers,
  readDurations,
  readEmails,
  readStartDates,
  readTitles,
} from './read-sentences.js';
import { chooseBest, toReading, type Reading } from './scoring.js';
import { readLines, toParagraphs } from './text-lines.js';

/**
 * Stored with every result, so that we can find what older rules have read. Raise it when a change
 * makes the same PDF give another result.
 */
export const EXTRACTOR_VERSION = 2;

/** The values are on the first pages. This also limits the work that a hostile PDF can cause. */
const MAX_TEXT_LENGTH = 100_000;

/** Without a colon or a gap behind the label, a name could be the rest of a sentence. */
const TEXT_AFTER_SPACE = 0.85;

const SEVERAL_WORDS = /^\s*(?:\S+\s+){3}/;
const AFTER_SEVERAL_WORDS = 0.65;

/**
 * Finds every value, with a confidence for each. The currency is that of the round, because an
 * amount in another one needs a warning.
 *
 * Labels are much better evidence than sentences. So a sentence is only used for a value that has
 * no label, or whose label is followed by nothing useful.
 */
export function extractValues(text: string, roundCurrency: string): ExtractedValues {
  const lines = readLines(text.slice(0, MAX_TEXT_LENGTH));
  const sentences = toParagraphs(lines);
  const candidates = findCandidates(lines);
  const isMonthFirst = beginsWithMonth(sentences);

  const applicantName = chooseBest(
    readLabelled(candidates, 'applicantName', (candidate) => findBehindLabel(findName, candidate)),
    () => readApplicantNames(sentences),
  );
  const projectTitle = chooseBest(
    readLabelled(candidates, 'projectTitle', (candidate) => findBehindLabel(findTitle, candidate)),
    () => readTitles(sentences),
  );
  return {
    applicantName,
    charityNumber: chooseBest(
      readLabelled(candidates, 'charityNumber', (candidate) => findCharityNumber(candidate.text)),
      () => readCharityNumbers(sentences),
    ),
    projectTitle,
    amountRequestedMinor: chooseBest(
      readLabelled(candidates, 'amountRequestedMinor', (candidate) =>
        doubtBehindWords(
          candidate.text,
          findRequestedAmount(candidate.text, candidate.label, roundCurrency),
        ),
      ),
      () => readAmounts(sentences, roundCurrency),
    ),
    projectStartDate: chooseBest(
      readLabelled(candidates, 'projectStartDate', (candidate) => {
        const [date, ...others] = findDates(candidate.text, isMonthFirst);
        // Of two dates in columns that ran together, we can't tell which one is the start.
        if (candidate.isShared && others.length > 0) return undefined;
        return doubtBehindWords(candidate.text, date);
      }),
      () => readStartDates(sentences, isMonthFirst),
    ),
    durationMonths: chooseBest(
      readLabelled(candidates, 'durationMonths', (candidate) =>
        doubtBehindWords(
          candidate.text,
          findDuration(candidate.text, candidate.label, isMonthFirst),
        ),
      ),
      () => readPeriod(candidates, isMonthFirst),
      () => readDurations(sentences),
    ),
    contactEmail: chooseBest(
      readLabelled(candidates, 'contactEmail', (candidate) => findContactEmail(candidate.text)),
      () => readEmails(sentences),
    ),
    programme: chooseBest<Programme>(
      readLabelled(candidates, 'programme', (candidate) => findProgrammeName(candidate.text)),
      () => {
        const name = applicantName.value;
        // "Community" in the name of a charity says little about this project.
        const text = name ? sentences.replaceAll(name, ' ') : sentences;
        return [toReading(suggestProgramme(projectTitle.value ?? '', text))];
      },
    ),
  };
}

/** What a parser recognises behind the labels of one field. */
function readLabelled<Value>(
  candidates: readonly Candidate[],
  field: LabelledField,
  parse: (candidate: Candidate) => FoundValue<Value> | undefined,
): Reading<Value>[] {
  return candidates
    .filter((candidate) => candidate.field === field)
    .flatMap((candidate) => {
      const found = parse(candidate);
      if (!found) return [];
      const { label, text, isSeparated, certainty } = candidate;
      const sourceText = `${label}${isSeparated ? ':' : ''} ${text}`;
      return [toReading({ ...found, text: sourceText }, certainty)];
    });
}

/**
 * Nearly any text could be a name or a title. So if only a space follows the label, it has to be a
 * clear one: "Project title Coding club" is accepted, "Project costs are high" is not.
 */
function findBehindLabel(
  find: (text: string) => FoundValue<string> | undefined,
  { label, text, isSeparated, isShared }: Candidate,
): FoundValue<string> | undefined {
  if (isShared) return undefined;
  const found = find(text);
  if (!found || isSeparated) return found;
  const isClear = label.includes(' ') && /^["'\p{Lu}\d]/u.test(text);
  return isClear ? { ...found, certainty: found.certainty * TEXT_AFTER_SPACE } : undefined;
}

/**
 * An amount, a date or a duration usually comes first. Behind several words, it can be about
 * something else: "To be agreed, about half of the £19,000 that we need".
 */
function doubtBehindWords<Value>(
  text: string,
  found: FoundValue<Value> | undefined,
): FoundValue<Value> | undefined {
  if (!found || !SEVERAL_WORDS.test(text.slice(0, found.index))) return found;
  return { ...found, certainty: found.certainty * AFTER_SEVERAL_WORDS };
}

/** For forms that ask for the first and last day instead of the duration. */
function readPeriod(candidates: readonly Candidate[], isMonthFirst: boolean): Reading<number>[] {
  const datesOf = (field: LabelledField) =>
    candidates
      .filter((candidate) => candidate.field === field)
      .flatMap(({ text }) => findDates(text, isMonthFirst));
  const [start, secondDate] = datesOf('projectStartDate');
  const end = datesOf('projectEndDate')[0] ?? secondDate;
  const duration = start && end && monthsBetween(start, end);
  return duration ? [toReading(duration)] : [];
}
