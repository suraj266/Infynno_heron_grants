/** Finds the labels on a page, also those that share a line or are split over several lines. */
import { matchExactLabel, matchLabel, type LabelMatch } from './match-label.js';
import { endOf, isAligned, type Cell, type TextLine } from './text-lines.js';

/** A cell, with the label that it begins with. */
export interface FormCell extends Cell {
  match: LabelMatch | undefined;
  /** The first and the last line of the cell. They differ if its label was split. */
  row: number;
  lastRow: number;
}

/** The lines of a form. An empty line has no cells. */
export type Form = readonly (readonly FormCell[])[];

/** In a narrow column, "Charity registration number" can take three lines. */
export const MAX_LABEL_LINES = 4;

/** No page has room for more. With this limit, a hostile text can't make the work grow without end. */
const MAX_CELLS_IN_LINE = 50;

/** Labels in one cell are headers if there are enough. "School project" is probably a value. */
const MIN_HEADERS = 2;
const MIN_ONE_WORD_HEADERS = 3;

export function readForm(lines: readonly TextLine[]): Form {
  const form = lines.map((line, row) =>
    line
      .flatMap(splitHeaders)
      .flatMap(splitPairs)
      .slice(0, MAX_CELLS_IN_LINE)
      .map((cell) => ({ ...cell, match: matchLabel(cell.text), row, lastRow: row })),
  );
  return joinSplitLabels(form);
}

/** Whether this cell is a label, even one we don't know, so that it can't be a value. */
export function isLabel({ text, match }: FormCell): boolean {
  if (text.endsWith(':')) return true;
  return match !== undefined && (match.isPhrase || match.ending !== 'space');
}

/**
 * "(at most 10 words)", or "Please give your project a short name". Only words that no title begins
 * with: "Grow your own food" must not be taken for a help text.
 */
const HINT =
  /^\(.*\)$|^(?:please|for example|e\.g\.|as shown|at most|no more than|leave (?:this )?(?:blank|empty))\b|^(?:maximum|between)\s[£€$\d]/i;

/** Whether the cell only explains the label above it. The value can still follow. */
export function isHint({ text }: Cell): boolean {
  return HINT.test(text);
}

/** Whether the cell holds nothing but the label. */
function isWhole(match: LabelMatch | undefined): boolean {
  return match?.rest === '';
}

/** In narrow tables, the headers can be so close that they look like one text. */
function splitHeaders(cell: Cell): Cell[] {
  const headers: Cell[] = [];
  let hasPhrase = false;
  let rest = cell.text;
  while (rest !== '') {
    const match = matchExactLabel(rest);
    if (!match || (match.meanings.length === 0 && !match.isPhrase)) return [cell];
    headers.push({ text: match.label, start: endOf(cell) - rest.length });
    hasPhrase ||= match.isPhrase;
    rest = match.rest;
  }
  return headers.length >= (hasPhrase ? MIN_HEADERS : MIN_ONE_WORD_HEADERS) ? headers : [cell];
}

/** Two pairs can follow each other closely: "Start date: 11 January 2027 Duration: 18 months". */
function splitPairs(cell: Cell): Cell[] {
  const match = matchLabel(cell.text);
  if (!match) return [cell];
  const restStart = cell.text.length - match.rest.length;
  for (const { index } of match.rest.matchAll(/(?<=[\s;,(])\p{Lu}/gu)) {
    const next = matchExactLabel(match.rest.slice(index));
    if (next?.ending !== 'colon' || !isClearInsideValue(next)) continue;
    const start = restStart + index;
    return [
      { text: cell.text.slice(0, start).trimEnd(), start: cell.start },
      ...splitPairs({ text: cell.text.slice(start), start: cell.start + start }),
    ];
  }
  return [cell];
}

/** In "The Big Project: music for all", the word "Project" is no label but part of the value. */
function isClearInsideValue({ isPhrase, meanings }: LabelMatch): boolean {
  return isPhrase || meanings.every(({ certainty }) => certainty > 0.9);
}

/** Makes one cell of a label such as "Name of" with "organisation" below it. */
function joinSplitLabels(form: Form): Form {
  const joinedParts = new Set<FormCell>();
  const joined = form.map((line) =>
    line.map((cell) => {
      if (joinedParts.has(cell)) return cell;
      const { label, parts } = findWholeLabel(form, cell);
      for (const part of parts) joinedParts.add(part);
      return label;
    }),
  );
  return joined.map((line) => line.filter((cell) => !joinedParts.has(cell)));
}

/** The longest label that begins in this cell, and the cells below that it is made of. */
function findWholeLabel(form: Form, cell: FormCell): { label: FormCell; parts: FormCell[] } {
  let whole: { label: FormCell; parts: FormCell[] } = { label: cell, parts: [] };
  const parts: FormCell[] = [];
  let text = cell.text;
  while (parts.length < MAX_LABEL_LINES - 1) {
    const previous = parts.at(-1) ?? cell;
    const next = findCellBelow(form, previous);
    if (!next || isNewLabel(previous, next)) break;
    parts.push(next);
    text += ` ${next.text}`;
    const match = matchExactLabel(text);
    if (match && isWhole(match)) {
      whole = { label: { ...cell, text, match, lastRow: next.row }, parts: [...parts] };
    }
  }
  return whole;
}

/** If the label is split and its value is not, the value stands on a line between the parts. */
function findCellBelow(form: Form, cell: FormCell): FormCell | undefined {
  const find = (line: readonly FormCell[] | undefined) =>
    line?.find((other) => isAligned(other, cell) || isCentred(other, cell));
  const line = form[cell.row + 1];
  if (!line || line.length === 0) return undefined;
  return find(line) ?? find(form[cell.row + 2]);
}

function isCentred(a: Cell, b: Cell): boolean {
  return Math.abs(a.start + endOf(a) - b.start - endOf(b)) <= 2;
}

/** "Project" above "Duration" are two labels. A small letter shows that a label goes on. */
function isNewLabel(cell: FormCell, next: FormCell): boolean {
  return isWhole(cell.match) && isWhole(next.match) && !/^\p{Ll}/u.test(next.text);
}
