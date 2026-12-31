/** Finds people in the text of a comment. A mention is "@" and someone's full name. */
import type { NamedRecord } from '@heron/shared';

/** How many people the list below the field shows. More letters make it shorter. */
const MAX_SUGGESTIONS = 6;

/** A part of a comment: plain text, or the mention of someone. */
export interface CommentPart {
  text: string;
  isMention: boolean;
}

/** Cuts a text into its mentions of these people and what is between them. */
export function splitByMentions(text: string, people: readonly NamedRecord[]): CommentPart[] {
  if (people.length === 0) return [{ text, isMention: false }];
  // With a group around the pattern, `split` also returns what it found: every second part.
  return text
    .split(new RegExp(`(${mentionPattern(people)})`, 'u'))
    .map((part, index) => ({ text: part, isMention: index % 2 === 1 }))
    .filter((part) => part.text !== '');
}

/** The ids of everyone a text mentions. If two people share a name, both of them. */
export function findMentionedIds(text: string, people: readonly NamedRecord[]): number[] {
  const names = new Set(
    splitByMentions(text, people)
      .filter(({ isMention }) => isMention)
      .map((mention) => mention.text.slice(1)),
  );
  return people.filter(({ name }) => names.has(name)).map(({ id }) => id);
}

/** Longer names come first, so that "@Ann Lee" isn't taken for "@Ann". */
function mentionPattern(people: readonly NamedRecord[]): string {
  const names = people
    .map(({ name }) => name)
    .toSorted((a, b) => b.length - a.length)
    .map((name) => name.replaceAll(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`));
  // Not inside a word or an email address.
  return String.raw`(?<![\p{L}\p{N}])@(?:${names.join('|')})(?![\p{L}\p{N}])`;
}

/** A mention that someone is typing right now. */
export interface StartedMention {
  /** Where its "@" is. */
  start: number;
  /** Where the caret is, which is behind the last letter so far. */
  end: number;
  /** What was typed after the "@". */
  query: string;
}

/** The mention that ends at the caret, if there is one. */
export function findStartedMention(text: string, caret: number): StartedMention | undefined {
  const match = /(?<![\p{L}\p{N}])@([^\n@]*)$/u.exec(text.slice(0, caret));
  return match ? { start: match.index, end: caret, query: match[1] ?? '' } : undefined;
}

/** The people whose first or last name starts with what was typed. */
export function suggestPeople(
  people: readonly NamedRecord[],
  { query }: StartedMention,
): NamedRecord[] {
  const typed = query.toLowerCase();
  return people
    .filter(({ name }) => ` ${name.toLowerCase()}`.includes(` ${typed}`))
    .slice(0, MAX_SUGGESTIONS);
}
