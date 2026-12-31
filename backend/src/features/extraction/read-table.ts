/** Reads tables with a row of headers at the top, and the values in the rows below it. */
import { isHint, isLabel, type Form, type FormCell } from './read-form.js';
import { endOf, isAligned, type Cell } from './text-lines.js';

/** The lines of a value, and the column where the longest of them ends. */
export interface TableValue {
  lines: readonly FormCell[];
  edge: number;
  /** The text also holds the values of other headers. */
  isShared: boolean;
}

/** What stands below each other, sorted by where it starts. */
interface Column {
  start: number;
  edge: number;
  cells: FormCell[];
}

/** With more space than this below a label, its value is missing. */
export const MAX_EMPTY_LINES = 2;

/** Enough for the costs of a project, with the total at the end. */
const MAX_LINES = 40;

/**
 * Finds the value below one of the headers. A table with several rows is a list, such as the costs
 * of a project. There, only the total can be the value we look for.
 */
export function findInTable(
  form: Form,
  headers: readonly FormCell[],
  header: FormCell,
): TableValue | undefined {
  const lines = readTableLines(form, headers);
  const total = isForAmount(header) && lines.find(([first]) => first && isTotal(first));
  const [row = [], nextRow = []] = total ? [total] : groupRows(lines, headers.length);
  const columns = toColumns(row);
  const isList = columns.length > 1 && toColumns(nextRow).length === columns.length;
  if (isList) return undefined;

  // Headers are often centred above their values, so the order says more than the position.
  const inOrder = columns.length === headers.length ? columns[headers.indexOf(header)] : undefined;
  if (inOrder) return toValue(inOrder, false);

  // A value is missing, or two of them are so close that they look like one.
  const isBelow = (other: FormCell) => (column: Column) =>
    column.start <= endOf(other) && other.start <= column.edge;
  const below = columns.filter(isBelow(header));
  const others = headers.filter((other) => other !== header);
  const own = below.find((column) => !others.some((other) => isBelow(other)(column)));
  if (own) return toValue(own, false);
  return below[0] && toValue(below[0], true);
}

/** The lines from the headers to the next label or a wide gap. An empty line has no cells. */
function readTableLines(form: Form, headers: readonly FormCell[]): (readonly FormCell[])[] {
  const lines: (readonly FormCell[])[] = [];
  let emptyLines = 0;
  const firstRow = Math.max(...headers.map(({ lastRow }) => lastRow)) + 1;
  for (const line of form.slice(firstRow, firstRow + MAX_LINES)) {
    emptyLines = line.length === 0 ? emptyLines + 1 : 0;
    if (emptyLines > MAX_EMPTY_LINES) break;
    if (line.some((cell) => isLabel(cell) && !isTotal(cell))) break;
    if (line.length > 0 && line.every(isHint)) continue;
    const isTight = line.length < headers.length;
    lines.push(isTight ? line.flatMap((cell) => splitUnderHeaders(cell, headers)) : line);
  }
  return lines;
}

/**
 * In a narrow table, the values can be so close that they look like one. A number that stands
 * exactly under the start of a header begins a new value. For words, this could be a coincidence.
 */
function splitUnderHeaders(cell: FormCell, headers: readonly FormCell[]): FormCell[] {
  const numbers = [...cell.text.matchAll(/(?<= )[\d£€$]/g)];
  const next = numbers.find(({ index }) =>
    headers.some((header) => isAligned({ start: cell.start + index }, header)),
  );
  if (!next) return [cell];
  const rest = { ...cell, text: cell.text.slice(next.index), start: cell.start + next.index };
  const first = { ...cell, text: cell.text.slice(0, next.index - 1) };
  return [first, ...splitUnderHeaders(rest, headers)];
}

/**
 * The cells of each row. If a value in it is wrapped, a row takes several lines. So a new one only
 * begins behind an empty line, or with a second line that has a value for every header.
 */
function groupRows(lines: readonly (readonly FormCell[])[], headerCount: number): FormCell[][] {
  // With only two columns, both values can be wrapped, and then a second full line is no new row.
  const isFull = (line: readonly FormCell[]) => headerCount > 2 && line.length === headerCount;
  const rows: (readonly FormCell[])[][] = [[]];
  for (const line of lines) {
    if (line.length === 0 || (isFull(line) && rows.at(-1)?.some(isFull))) rows.push([]);
    if (line.length > 0) rows.at(-1)?.push(line);
  }
  return rows.filter((row) => row.length > 0).map((row) => row.flat());
}

function toColumns(cells: readonly FormCell[]): Column[] {
  const columns: Column[] = [];
  for (const cell of cells.toSorted((a, b) => a.start - b.start)) {
    const last = columns.at(-1);
    if (last && cell.start < last.edge) {
      last.cells.push(cell);
      last.edge = Math.max(last.edge, endOf(cell));
    } else {
      columns.push({ start: cell.start, edge: endOf(cell), cells: [cell] });
    }
  }
  return columns;
}

function toValue({ cells, edge }: Column, isShared: boolean): TableValue {
  return { lines: cells.toSorted((a, b) => a.row - b.row), edge, isShared };
}

function isForAmount({ match }: FormCell): boolean {
  return match?.meanings.some(({ field }) => field === 'amountRequestedMinor') ?? false;
}

function isTotal({ text }: Cell): boolean {
  return /^(?:grand )?total:?$/i.test(text);
}
