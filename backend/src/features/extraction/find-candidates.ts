/** Finds what stands next to each label or below it. The parsers check if it is a real value. */
import type { LabelledField } from './labels.js';
import type { LabelMatch } from './match-label.js';
import {
  isHint,
  isLabel,
  MAX_LABEL_LINES,
  readForm,
  type Form,
  type FormCell,
} from './read-form.js';
import { findInTable, MAX_EMPTY_LINES } from './read-table.js';
import { ALIGNMENT_TOLERANCE, endOf, isAligned, type Cell, type TextLine } from './text-lines.js';

/** A text that is probably the value of a field, because of the label it belongs to. */
export interface Candidate {
  field: LabelledField;
  /** From 0 to 1: how surely the label means this field, and this text belongs to the label. */
  certainty: number;
  /** As the PDF writes it, with a hint such as the unit: "Duration (months)". */
  label: string;
  /** The value. Lines that it wraps onto are joined, any other line begins with a line break. */
  text: string;
  /** False if only a space stands between the two, so that both could be part of a sentence. */
  isSeparated: boolean;
  /**
   * The text also holds the values of other labels, and we can't see where each one begins. A date
   * can still be recognised in it, a name can't.
   */
  isShared: boolean;
}

/** The lines of a value, and the column where the longest one of them could end. */
interface Value {
  lines: readonly Cell[];
  edge: number;
  isBelow?: boolean;
  isShared?: boolean;
}

/** The column of a table that holds the values, next to the one with the labels. */
interface ValueColumn {
  labels: { start: number };
  start: number;
  edge: number;
}

/** A value below its label is less certain, because it could also be something else. */
const CERTAINTY_BELOW = 0.95;
const CERTAINTY_SHARED = 0.8;

/** A longer text is a summary, and not one of the values we look for. */
const MAX_VALUE_LINES = 5;

/** A line that fills this part of its column was wrapped. Not all of it: letters differ in width. */
const FULL_LINE = 0.85;

/** Even a short document has lines of about this length, if its text is wrapped at all. */
const MIN_PAGE_WIDTH = 60;

/** How many lines around a value show how wide its column is. */
const COLUMN_REACH = 20;

/** Every text that has the label of a field, in the order of the document. */
export function findCandidates(lines: readonly TextLine[]): Candidate[] {
  const form = readForm(lines);
  const pageEdge = lines.flat().reduce((edge, cell) => Math.max(edge, endOf(cell)), MIN_PAGE_WIDTH);
  return form.flat().flatMap((cell) => {
    const { match } = cell;
    if (!match || match.meanings.length === 0) return [];
    const value =
      match.rest === ''
        ? (findBeside(form, cell) ?? findBelow(form, cell, pageEdge))
        : findBehind(form, cell, match.rest, pageEdge);
    return value ? toCandidates(match, value) : [];
  });
}

function toCandidates(match: LabelMatch, { lines, edge, isBelow, isShared }: Value): Candidate[] {
  const text = joinLines(lines, edge);
  const placement = (isBelow ? CERTAINTY_BELOW : 1) * (isShared ? CERTAINTY_SHARED : 1);
  return match.meanings.map(({ field, certainty }) => ({
    field,
    certainty: certainty * placement,
    label: match.label,
    text,
    isSeparated: match.ending !== 'space',
    isShared: isShared ?? false,
  }));
}

/** "Label: value" */
function findBehind(form: Form, label: FormCell, text: string, pageEdge: number): Value {
  const first = { ...label, text, start: endOf(label) - text.length };
  const edge = Math.min(nextLabelStart(form, label), pageEdge);
  return { lines: addWrappedLines(form, label, withNextCells(form, label, first), edge), edge };
}

/**
 * The value in the next column of a table. Its label can stand next to the first line, but also
 * next to the middle one. Then the value begins above its label.
 */
function findBeside(form: Form, label: FormCell): Value | undefined {
  const column = findValueColumn(form, label);
  const first = column && findFirstLine(form, label, column);
  if (!first) return undefined;

  const own = rowsOf(label).flatMap((row) => findLine(form, row, column) ?? []);
  const lines = [...findLinesAbove(form, label, column, first), ...own];
  for (let row = label.lastRow + 1; lines.length < MAX_VALUE_LINES; row += 1) {
    const line = findLine(form, row, column);
    if (lines.length === 0 || !line || findLabel(form, row, column)) break;
    if (belongsToNextLabel(form, line, column)) break;
    lines.push(line);
  }
  return lines.length > 0 ? { lines, edge: column.edge } : undefined;
}

function findValueColumn(form: Form, label: FormCell): ValueColumn | undefined {
  const nextLabel = nextLabelStart(form, label);
  for (const row of rowsWithValue(label)) {
    const cell = form[row]?.find(({ start }) => start > label.start + ALIGNMENT_TOLERANCE);
    if (!cell || cell.start >= nextLabel) continue;
    if (isLabel(cell)) return undefined;
    const nearby = form.slice(Math.max(0, row - COLUMN_REACH), row + COLUMN_REACH).flat();
    const edges = nearby.filter((other) => isAligned(other, cell)).map(endOf);
    return { labels: label, start: cell.start, edge: Math.max(...edges) };
  }
  return undefined;
}

function findFirstLine(form: Form, label: FormCell, column: ValueColumn): FormCell | undefined {
  return rowsWithValue(label).flatMap((row) => findLine(form, row, column) ?? [])[0];
}

/** The lines above a label that its value begins with. `first` is the next line of that value. */
function findLinesAbove(
  form: Form,
  label: FormCell,
  column: ValueColumn,
  first: FormCell,
): FormCell[] {
  const lines: FormCell[] = [];
  for (let row = label.row - 1; lines.length < MAX_VALUE_LINES; row -= 1) {
    const line = findLine(form, row, column);
    const isLineOfValue = line && isFull(line, lines[0] ?? first, column.edge);
    const labelAbove = findLabel(form, row, column);
    if (labelAbove) {
      // A label with nothing next to it has its value below, so the first line belongs to it.
      const hasValue = rowsOf(labelAbove).some((other) => findLine(form, other, column));
      if (!hasValue) return lines.slice(1);
      // The text runs on from the value of the label above, so it belongs to that one. But if there
      // is nothing next to our label, it must stand between two lines of its own value.
      if (isLineOfValue) return first.row > label.lastRow ? lines.slice(-1) : [];
    }
    if (!isLineOfValue) break;
    lines.unshift(line);
  }
  return lines;
}

/** Whether the value of the next label begins with this line, above that label. */
function belongsToNextLabel(form: Form, line: FormCell, column: ValueColumn): boolean {
  for (let row = line.row + 1; row <= line.row + MAX_VALUE_LINES; row += 1) {
    const label = findLabel(form, row, column);
    if (!label) continue;
    const first = findFirstLine(form, label, column);
    const above = first ? findLinesAbove(form, label, column, first) : [];
    return above.some((other) => other.row === line.row);
  }
  return false;
}

/** The text in the column with the values. */
function findLine(form: Form, row: number, column: ValueColumn): FormCell | undefined {
  const cell = form[row]?.find((other) => isAligned(other, column));
  return cell && !isLabel(cell) ? withNextCells(form, cell, cell) : undefined;
}

/** Whatever stands in the column with the labels, on this line or split over it. */
function findLabel(form: Form, row: number, column: ValueColumn): FormCell | undefined {
  return form
    .slice(Math.max(0, row - MAX_LABEL_LINES + 1), row + 1)
    .flat()
    .find(
      (cell) =>
        cell.lastRow >= row &&
        cell.start < column.start - ALIGNMENT_TOLERANCE &&
        endOf(cell) > column.labels.start,
    );
}

/** The value under its label, as in a table with headers, or below a question. */
function findBelow(form: Form, label: FormCell, pageEdge: number): Value | undefined {
  const headers = findHeaders(form, label);
  if (headers.length > 1) {
    const value = findInTable(form, headers, label);
    return value && { ...value, isBelow: true };
  }

  const value = form
    .slice(label.lastRow + 1, label.lastRow + MAX_EMPTY_LINES + 2)
    .flat()
    .find((cell) => cell.start >= label.start - ALIGNMENT_TOLERANCE && !isHint(cell));
  if (!value || isLabel(value)) return undefined;
  const first = withNextCells(form, value, value);
  return { lines: addWrappedLines(form, value, first, pageEdge), edge: pageEdge, isBelow: true };
}

/** What stands next to a label, from left to right, also if some of it is split over more lines. */
function findHeaders(form: Form, label: FormCell): FormCell[] {
  return form
    .slice(Math.max(0, label.row - MAX_LABEL_LINES + 1), label.lastRow + 1)
    .flat()
    .filter((cell) => cell.lastRow >= label.row)
    .sort((a, b) => a.start - b.start);
}

/** Adds the next lines while they continue the value. `label` is where its paragraph starts. */
function addWrappedLines(form: Form, label: Cell, first: FormCell, edge: number): Cell[] {
  const hasOwnColumn = first.start > label.start + ALIGNMENT_TOLERANCE;
  const lines = [first];
  for (let row = first.row + 1; lines.length < MAX_VALUE_LINES; row += 1) {
    // Cells further to the left can belong to another pair, in the left half of the page.
    const line = form[row]?.find(({ start }) => start >= label.start - ALIGNMENT_TOLERANCE);
    const previous = lines.at(-1);
    if (!line || !previous || isLabel(line)) break;
    // Behind a label, the column of the value belongs to it. Anywhere else the next line is a new
    // paragraph, unless the one before was full.
    const isInColumn = hasOwnColumn && isAligned(line, first);
    if (!isInColumn && !(isAligned(line, label) && isFull(previous, line, edge))) break;
    lines.push(line);
  }
  return lines;
}

/** Two spaces are often just a typing habit, so what follows still belongs to the value. */
function withNextCells(form: Form, cell: FormCell, value: FormCell): FormCell {
  const line = form[cell.row] ?? [];
  let { text } = value;
  let end = endOf(value);
  for (const next of line.slice(line.indexOf(cell) + 1)) {
    if (next.match || next.start - end !== 2) break;
    text += ` ${next.text}`;
    end = endOf(next);
  }
  return { ...value, text };
}

function joinLines(lines: readonly Cell[], edge: number): string {
  return lines.reduce((text, line, index) => {
    const previous = lines[index - 1];
    if (!previous) return line.text;
    if (!isFull(previous, line, edge)) return `${text}\n${line.text}`;
    const isBrokenWord = /\p{L}-$/u.test(text) || isBrokenEmail(previous, line, edge);
    return isBrokenWord ? text + line.text : `${text} ${line.text}`;
  }, '');
}

/** A narrow column breaks a long email address wherever the line ends. */
function isBrokenEmail(line: Cell, next: Cell, edge: number): boolean {
  const isFilled = line.text.length >= (edge - line.start) * FULL_LINE;
  return (
    isFilled &&
    /^[^\s@]+@[^\s@]+$/.test(line.text + next.text) &&
    /^(?!www\.|https?:)[a-z.@-]/.test(next.text)
  );
}

/** Whether the first word of the next line had no room at the end of this one. */
function isFull(line: Cell, next: Cell, edge: number): boolean {
  const [firstWord = ''] = next.text.split(' ');
  return line.text.length + 1 + firstWord.length >= (edge - line.start) * FULL_LINE;
}

/** Where the next pair of label and value begins on the same line. */
function nextLabelStart(form: Form, label: FormCell): number {
  const next = form[label.row]?.find((cell) => cell.start > label.start && isLabel(cell));
  return next?.start ?? Infinity;
}

function rowsOf({ row, lastRow }: FormCell): number[] {
  return Array.from({ length: lastRow - row + 1 }, (_, index) => row + index);
}

/** If a value has two lines, its label can stand between them, with nothing on its own line. */
function rowsWithValue(label: FormCell): number[] {
  return [...rowsOf(label), label.lastRow + 1];
}
