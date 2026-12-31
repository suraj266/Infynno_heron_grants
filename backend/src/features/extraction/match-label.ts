import { APPLICATION_FIELDS } from '@heron/shared';
import { FIELD_LABELS, OTHER_LABELS, type LabelledField } from './labels.js';

/** A field that a label can announce, and how surely it does, from 0 to 1. */
interface Meaning {
  field: LabelledField;
  certainty: number;
}

/** A label at the beginning of a text. */
export interface LabelMatch {
  /** As the PDF writes it, with a hint such as the unit: "Duration (months)". */
  label: string;
  /** Empty for something we don't need, such as a phone number. */
  meanings: readonly Meaning[];
  /**
   * What follows the label. A question mark counts as a colon. With only a "space", the text could
   * also be a normal sentence.
   */
  ending: 'colon' | 'dash' | 'space' | 'end';
  /** More than one word, which rarely is anything other than a label. */
  isPhrase: boolean;
  /** The text after that. */
  rest: string;
}

const LABELLED_FIELDS: readonly LabelledField[] = [...APPLICATION_FIELDS, 'projectEndDate'];

/** Every known label with its meanings. */
const KNOWN_LABELS = new Map<string, readonly Meaning[]>(OTHER_LABELS.map((label) => [label, []]));
for (const field of LABELLED_FIELDS) {
  for (const { certainty, labels } of FIELD_LABELS[field]) {
    for (const label of labels) {
      KNOWN_LABELS.set(label, [...(KNOWN_LABELS.get(label) ?? []), { field, certainty }]);
    }
  }
}

const LONGEST_LABEL = Math.max(...[...KNOWN_LABELS.keys()].map((label) => label.split(' ').length));

/** Other ways to write the words in our labels. */
const SAME_WORDS = new Map(
  Object.entries({
    '#': 'number',
    '№': 'number',
    '&': 'and',
    '/': 'or',
    'e-mail': 'email',
    no: 'number',
    nr: 'number',
    num: 'number',
    org: 'organisation',
    organization: 'organisation',
    program: 'programme',
    reg: 'registered',
  }),
);

/** Words that change nothing about which value a label asks for. */
const SKIPPED_WORDS = new Set(
  `a an the your our this please enter state give provide specify proposed planned expected
  anticipated estimated intended preferred approximate full brief`.split(/\s+/),
);

/** Are often a value too, as in "Type of organisation   Charity". So they need a colon. */
const ALSO_VALUES = new Set(['charity', 'group', 'school', 'company', 'other']);

/** "3.", "3.1", "(b)", "Q3:" and "Question 3" in front of a label. */
const NUMBERING =
  /^(?:(?:question|section|q)\s*)?\(?(?:[a-z]?\d{1,2}(?:\.\d{1,2})*[a-z]?|[a-z](?=[.)]))(?:[.):]+\s*|\s+)/i;

/** A word, or a sign that stands for one. The dot belongs to an abbreviation, not to a sentence. */
const WORD =
  /\s*([\p{L}\p{N}]+(?:['-][\p{L}\p{N}]+)*|[#№&/])(?:(?<=\b(?:no|nr|num|org|ref|reg|tel))\.)?/iuy;

/** Belongs to the label and not to the value: "(months)", "*", "in £" or "from us". */
const HINTS = [
  String.raw`\s*(?:\([^()]*\)|\[[^[\]]*\]|\*|[£€$](?=\s*:))`,
  String.raw`\s+in\s+(?:months|years|weeks|pounds|euros|dollars|[A-Z]{3}\b|[£€$])`,
  String.raw`\s+(?:from\s+(?:us|(?:the|our)\s+(?:\p{L}+\s+){0,2}(?:[Ff]oundation|[Tt]rust|[Ff]und))|for\s+this\s+project)\b`,
];
const HINT = new RegExp(`(?:${HINTS.join('|')})*`, 'uy');

const ENDING = /(?<colon>\s*[:?][\s*]*)|(?<dash>\s+[=>–—-]+(?:\s+|$))|(?<end>\s*$)|(?<space>\s+)/y;

/** A colon a few words later, as in "Project manager: ...", means that the label goes on. */
const LONGER_LABEL = /^[\p{L}\s'/()&-]{1,40}:/u;

/** Some forms put words in front of a label, such as "Overall project duration". */
const WORDS_BEFORE = /^(?:[\p{L}'-]+\s+){1,3}/u;

/** "When will the project start", and then "and how long will it last?" */
const QUESTION = /^(?:how|what|when|who)\b/i;
const REST_OF_QUESTION = /^([^?:]{1,80})\?\s*/;
const CERTAINTY_WITH_OTHER_WORDS = 0.6;

/**
 * Finds the label at the beginning of a text. Unknown words in front of a clear label are accepted,
 * but then it is less certain: "Partner organisation name" isn't the applicant.
 */
export function matchLabel(text: string): LabelMatch | undefined {
  const direct = matchExactLabel(text);
  if (direct) return direct;

  for (const start of wordStarts(text)) {
    const match = matchLabelAt(text, start);
    if (match?.isPhrase && match.ending !== 'space') {
      return { ...match, meanings: lessCertain(match.meanings) };
    }
  }
  return undefined;
}

/** Like `matchLabel`, but the text must begin with the label, or with its number in the form. */
export function matchExactLabel(text: string): LabelMatch | undefined {
  return matchLabelAt(text, numberingLength(text)) ?? matchLabelAt(text, 0);
}

function numberingLength(text: string): number {
  return NUMBERING.exec(text)?.[0].length ?? 0;
}

/** Where a label can begin behind other words. Behind a number, it would be part of a value. */
function wordStarts(text: string): number[] {
  const first = numberingLength(text);
  const [before = ''] = WORDS_BEFORE.exec(text.slice(first)) ?? [];
  return [...before.matchAll(/\s+/g)].map(({ 0: space, index }) => first + index + space.length);
}

function matchLabelAt(text: string, start: number): LabelMatch | undefined {
  const known = findLongestLabel(text, start);
  if (!known) return undefined;

  const labelEnd = known.end + lengthAt(HINT, text, known.end);
  ENDING.lastIndex = labelEnd;
  const separator = ENDING.exec(text);
  if (!separator) return undefined;
  const ending = endingOf(separator);
  const rest = text.slice(labelEnd + separator[0].length);
  const match = { label: text.slice(0, labelEnd), isPhrase: known.isPhrase, ending, rest };
  if (ending !== 'colon' && ALSO_VALUES.has(match.label.toLowerCase())) return undefined;

  // Without a colon, a small first letter means that we are in the middle of a sentence.
  if (ending !== 'colon' && /^\p{Ll}/u.test(text)) return undefined;
  const question = QUESTION.test(text.slice(start)) ? REST_OF_QUESTION.exec(rest) : null;
  if (ending === 'space' && question) {
    return {
      label: `${match.label} ${question[1]}`,
      meanings: lessCertain(known.meanings),
      isPhrase: true,
      ending: 'colon',
      rest: rest.slice(question[0].length),
    };
  }
  if (ending === 'space' && LONGER_LABEL.test(rest)) {
    return known.isPhrase ? { ...match, meanings: [] } : undefined;
  }
  return { ...match, meanings: known.meanings };
}

function lessCertain(meanings: readonly Meaning[]): Meaning[] {
  return meanings.map(({ field, certainty }) => ({
    field,
    certainty: certainty * CERTAINTY_WITH_OTHER_WORDS,
  }));
}

function endingOf({ groups }: RegExpExecArray): LabelMatch['ending'] {
  if (groups?.colon !== undefined) return 'colon';
  if (groups?.dash !== undefined) return 'dash';
  return groups?.end !== undefined ? 'end' : 'space';
}

/** The longest one wins: "Project start" is not the label "Project". */
function findLongestLabel(text: string, start: number) {
  let longest: { meanings: readonly Meaning[]; isPhrase: boolean; end: number } | undefined;
  const words: string[] = [];
  let end = start;
  while (words.length < LONGEST_LABEL) {
    WORD.lastIndex = end;
    const match = WORD.exec(text);
    if (!match) break;
    end = WORD.lastIndex;
    const word = (match[1] ?? '').toLowerCase().replace(/'s$/, '');
    if (SKIPPED_WORDS.has(word)) continue;
    words.push(SAME_WORDS.get(word) ?? word);
    const meanings = KNOWN_LABELS.get(words.join(' '));
    if (meanings) longest = { meanings, isPhrase: words.length > 1, end };
  }
  return longest;
}

/** How many characters a sticky pattern matches at a position. */
function lengthAt(pattern: RegExp, text: string, position: number): number {
  pattern.lastIndex = position;
  return pattern.exec(text)?.[0].length ?? 0;
}
