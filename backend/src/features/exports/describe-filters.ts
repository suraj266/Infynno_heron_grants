import {
  PROGRAMME_LABELS,
  STATE_LABELS,
  type CreateExportInput,
  type NamedRecord,
} from '@heron/shared';
import { DateTime } from 'luxon';

/** A record that a filter names by its id. */
interface FilterRecord {
  kind: 'round' | 'user';
  id: number;
}

/** The records whose names `describeFilters` needs. */
export function recordsIn({ round, reviewer }: CreateExportInput): FilterRecord[] {
  const records: FilterRecord[] = [];
  if (round !== undefined) records.push({ kind: 'round', id: round });
  if (reviewer !== undefined) records.push({ kind: 'user', id: reviewer });
  return records;
}

/**
 * The filters of an export in words, such as "Round: Spring 2027", as they are called above the
 * application list. The order isn't one of them.
 */
export function describeFilters(
  { round, state, programme, reviewer, receivedFrom, receivedTo }: CreateExportInput,
  findName: (record: FilterRecord) => NamedRecord | null,
): string[] {
  // An address can hold the id of a record that doesn't exist. The export is then empty.
  const nameOf = (record: FilterRecord) => findName(record)?.name ?? `#${record.id}`;
  const filters: string[] = [];
  if (round !== undefined) filters.push(`Round: ${nameOf({ kind: 'round', id: round })}`);
  if (state) filters.push(`State: ${STATE_LABELS[state]}`);
  if (programme) filters.push(`Programme: ${PROGRAMME_LABELS[programme]}`);
  if (reviewer !== undefined) filters.push(`Reviewer: ${nameOf({ kind: 'user', id: reviewer })}`);
  if (receivedFrom) filters.push(`Received from: ${formatDay(receivedFrom)}`);
  if (receivedTo) filters.push(`Received to: ${formatDay(receivedTo)}`);
  return filters;
}

/** "2027-01-20" becomes "20 Jan 2027", as on every page. */
function formatDay(day: string): string {
  return DateTime.fromISO(day).setLocale('en-GB').toFormat('d LLL yyyy');
}
