import type { FoundValue } from './found-value.js';

/** As long as the columns in the database, and as what a person may type. */
const MAX_NAME_LENGTH = 200;
const MAX_TITLE_LENGTH = 300;

/** What forms and people write when there is nothing to say. */
const PLACEHOLDER =
  /^(?:n\/?a|none|nil|yes|no|tb[acd]|unknown|pending|not (?:applicable|known|available|yet)\b.*|to be (?:confirmed|agreed|decided)\b.*|(?:click|tap)\b.*\btext.*|please (?:enter|select|choose)\b.*|enter\b.*\bhere)$/i;

/**
 * "Riverside Youth Trust (registered charity no. 1187654)", and whatever follows that. A name can
 * hold these words too, as in "Tideway Theatre Company 2010". So this takes a number as long as a
 * registration has, and a bracket, comma, dash or word that shows that the name has ended.
 *
 * It starts only where a gap begins, and looks just a little ahead for the number. That keeps it
 * quick for a hostile text that repeats these words.
 */
const REGISTRATION_BEHIND_NAME = new RegExp(
  [
    String.raw`(?<![\s,(–—-])`,
    String.raw`(?:\s*[,(–—-][\s,(–—-]*(?:a\s+)?(?:reg(?:istered|\.)?\s+)?`,
    String.raw`|\s+(?:reg(?:istered|\.)?\s+|(?=charity\s+(?:no\b|number|reg))))`,
    String.raw`(?:charity|company)\b\D{0,60}\d{6,8}(?!\d).*`,
  ].join(''),
  'i',
);

/** "Oakwell Night Shelter, a charity in the north of the town" */
const EXPLANATION_BEHIND_NAME = /,\s+(?:an?|which|who|based in)\s.*$/;

/** A dot at the end that belongs to the name. */
const ABBREVIATION_AT_END = /\b(?:ltd|inc|co|corp|assoc|[a-z])\.$/i;

/** The start of an explanation. A name or title never begins like this. */
const SENTENCE_START = /^(?:we|our|i|it|this|the (?:project|applicant|organisation)|to) [a-z]/i;

const MAX_WORDS_IN_NAME = 14;
const MAX_WORDS_IN_TITLE = 25;

const IS_A_SENTENCE = 0.5;
const WAS_CUT = 0.6;

/** Reads the name of an organisation from the text behind a label. An address can follow it. */
export function findName(text: string): FoundValue<string> | undefined {
  const name = tidy(
    firstLine(text).replace(REGISTRATION_BEHIND_NAME, '').replace(EXPLANATION_BEHIND_NAME, ''),
  );
  // An address or a link can stand where the name should be.
  if (/@|^(?:https?:|www\.)/i.test(name)) return undefined;
  return toFoundText(text, name, MAX_NAME_LENGTH, MAX_WORDS_IN_NAME);
}

/** Reads the title of a project from the text behind a label. */
export function findTitle(text: string): FoundValue<string> | undefined {
  return toFoundText(text, tidy(firstLine(text)), MAX_TITLE_LENGTH, MAX_WORDS_IN_TITLE);
}

function firstLine(text: string): string {
  return text.split('\n', 1)[0] ?? '';
}

/** A paragraph below a heading such as "The project" describes it, but is not its title. */
function isParagraph(text: string, maxWords: number): boolean {
  return text.split(' ').length > maxWords && /\p{Ll}[.!?] \p{Lu}/u.test(text);
}

/** Removes what is around the value: quotes, separators, a full stop, or "Answer:". */
function tidy(text: string): string {
  const trimmed = text
    .replaceAll(/\s+/g, ' ')
    .replace(/^\s*(?:answer|response|a):/i, '')
    .replaceAll(/^[\s:;,*–—-]+|[\s:;,*–—-]+$/g, '')
    .replace(/^(["'])(.*)\1$/, '$2');
  return ABBREVIATION_AT_END.test(trimmed) ? trimmed : trimmed.replace(/\.+$/, '');
}

function toFoundText(
  source: string,
  value: string,
  maxLength: number,
  maxWords: number,
): FoundValue<string> | undefined {
  if (!/\p{L}{2}/u.test(value) || PLACEHOLDER.test(value)) return undefined;
  if (isParagraph(value, maxWords)) return undefined;
  const isSentence = SENTENCE_START.test(value) || value.split(' ').length > maxWords;
  const found = {
    value,
    certainty: isSentence ? IS_A_SENTENCE : 1,
    warning: null,
    index: 0,
    text: source,
  };
  if (value.endsWith('…')) {
    const warning = 'The PDF shows only the beginning of this.';
    return { ...found, certainty: found.certainty * WAS_CUT, warning };
  }
  if (value.length <= maxLength) return found;
  return {
    ...found,
    value: cutAtWord(value, maxLength),
    certainty: found.certainty * WAS_CUT,
    warning: `Only the first ${maxLength} characters were kept.`,
  };
}

/** Shortens a text without leaving half a word, or half of a character that needs two units. */
export function cutAtWord(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text
    .slice(0, maxLength)
    .replace(/\s\S*$/, '')
    .toWellFormed();
}
