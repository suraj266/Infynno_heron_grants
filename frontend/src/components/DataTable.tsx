import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import styles from './DataTable.module.css';
import { Loading } from './Loading';

/** One column of a table. `Key` is what the API calls the things it can sort by. */
export interface Column<Row, Key extends string = never> {
  /** Different for every column. */
  header: string;
  cell: (row: Row) => ReactNode;
  /** `end` is for numbers and amounts, so that their digits line up. */
  align?: 'start' | 'end';
  /** Left out for a column that can't be sorted by. */
  sortKey?: Key;
}

/** What a table is sorted by. */
export interface Sort<Key extends string> {
  key: Key;
  direction: 'asc' | 'desc';
}

interface DataTableProps<Row, Key extends string> {
  /** What the table lists, for screen readers. */
  label: string;
  columns: readonly Column<Row, Key>[];
  /** Undefined until the first answer has arrived. */
  rows: readonly Row[] | undefined;
  rowKey: (row: Row) => string | number;
  /**
   * The page of a row. The first column's content becomes a link to it, and a click anywhere else
   * on the row follows that link. Keyboards and screen readers get one ordinary link per row.
   */
  rowLink?: (row: Row) => string;
  /** What the browser's history keeps with those pages, such as the way back to this one. */
  rowLinkState?: unknown;
  /** Opens a row in a drawer. The same as `rowLink`, but with a button instead of a link. */
  onOpenRow?: (row: Row) => void;
  sort?: Sort<Key>;
  onSort?: (sort: Sort<Key>) => void;
  /** True while `rows` are still those of the last page or filter. They stay, but faded. */
  isUpdating?: boolean;
  /** Shown when there are no rows, such as an `EmptyState`. */
  empty: ReactNode;
}

/** A list of records, one in each row. */
export function DataTable<Row, Key extends string = never>({
  label,
  columns,
  rows,
  rowKey,
  rowLink,
  rowLinkState,
  onOpenRow,
  sort,
  onSort,
  isUpdating = false,
  empty,
}: DataTableProps<Row, Key>) {
  const [firstColumn, ...otherColumns] = columns;

  /** The first cell holds the one link or button that stands for the whole row. */
  function opener(row: Row, content: ReactNode): ReactNode {
    if (rowLink) {
      return (
        <Link to={rowLink(row)} state={rowLinkState} className={styles.opener}>
          {content}
        </Link>
      );
    }
    if (onOpenRow) {
      return (
        <button
          type="button"
          className={styles.opener}
          aria-haspopup="dialog"
          onClick={() => onOpenRow(row)}
        >
          {content}
        </button>
      );
    }
    return content;
  }

  return (
    // Can have focus, because the arrow keys only scroll what has it.
    <div className={styles.box} role="region" aria-label={label} tabIndex={0}>
      <table className={styles.table} aria-label={label}>
        <thead>
          <tr>
            {columns.map((column) => (
              <HeadingCell key={column.header} column={column} sort={sort} onSort={onSort} />
            ))}
          </tr>
        </thead>
        <tbody className={styles.rows} aria-busy={isUpdating}>
          {rows?.map((row) => (
            <tr key={rowKey(row)} className={styles.row}>
              {firstColumn && (
                <td className={cellClass(firstColumn)}>{opener(row, firstColumn.cell(row))}</td>
              )}
              {otherColumns.map((column) => (
                <td key={column.header} className={cellClass(column)}>
                  {column.cell(row)}
                </td>
              ))}
            </tr>
          ))}
          {!rows?.length && (
            <tr>
              <td className={styles.instead} colSpan={columns.length}>
                {rows ? empty : <Loading />}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

interface HeadingCellProps<Row, Key extends string> {
  column: Column<Row, Key>;
  sort: Sort<Key> | undefined;
  onSort: ((sort: Sort<Key>) => void) | undefined;
}

/** A column's heading, which is a button if the table can be sorted by it. */
function HeadingCell<Row, Key extends string>({
  column: { header, align, sortKey },
  sort,
  onSort,
}: HeadingCellProps<Row, Key>) {
  const className = `${styles.heading} ${align === 'end' ? styles.end : ''}`;
  if (sortKey === undefined || !onSort) {
    return (
      <th className={className} scope="col">
        {header}
      </th>
    );
  }

  const direction = sort?.key === sortKey ? sort.direction : undefined;
  const Arrow = direction === undefined ? ChevronsUpDown : ARROWS[direction];
  return (
    <th className={className} scope="col" aria-sort={direction && ARIA_SORT[direction]}>
      <button
        type="button"
        className={styles.sort}
        // The newest, highest or largest is what people look for, so that comes first.
        onClick={() => onSort({ key: sortKey, direction: direction === 'desc' ? 'asc' : 'desc' })}
      >
        {header}
        <Arrow />
      </button>
    </th>
  );
}

const ARROWS = { asc: ArrowUp, desc: ArrowDown } as const;
const ARIA_SORT = { asc: 'ascending', desc: 'descending' } as const;

function cellClass<Row, Key extends string>({ align }: Column<Row, Key>): string {
  return `${styles.cell} ${align === 'end' ? styles.end : ''}`;
}
