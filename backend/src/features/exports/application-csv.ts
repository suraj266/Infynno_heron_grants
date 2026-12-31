/** What the CSV file of applications looks like. */
import { PRIORITY_LABELS, PROGRAMME_LABELS, STATE_LABELS, toAmountText } from '@heron/shared';
import { BYTE_ORDER_MARK, toCsvLine, type CsvValue } from '../../infrastructure/csv.js';
import type { ExportedApplication } from './exported-applications.repository.js';

interface Column {
  header: string;
  value: (application: ExportedApplication) => CsvValue;
}

/**
 * The columns in their order. Times are in UTC and say so, because a file gets passed on to people
 * who don't know whose clock it was written by.
 */
const COLUMNS: readonly Column[] = [
  { header: 'ID', value: ({ id }) => id },
  { header: 'External reference', value: ({ externalReference }) => externalReference },
  { header: 'Round', value: ({ round }) => round.name },
  { header: 'State', value: ({ state }) => STATE_LABELS[state] },
  { header: 'Late', value: ({ isLate }) => (isLate ? 'Yes' : 'No') },
  { header: 'Received (UTC)', value: ({ receivedAt }) => receivedAt },
  { header: 'Applicant name', value: ({ applicantName }) => applicantName },
  { header: 'Linked applicant', value: ({ linkedApplicant }) => linkedApplicant },
  { header: 'Charity number', value: ({ charityNumber }) => charityNumber },
  { header: 'Project title', value: ({ projectTitle }) => projectTitle },
  { header: 'Programme', value: ({ programme }) => programme && PROGRAMME_LABELS[programme] },
  { header: 'Amount requested', value: ({ amountRequestedMinor }) => amount(amountRequestedMinor) },
  { header: 'Currency', value: ({ round }) => round.currency },
  { header: 'Project start', value: ({ projectStartDate }) => projectStartDate },
  { header: 'Duration (months)', value: ({ durationMonths }) => durationMonths },
  { header: 'Contact email', value: ({ contactEmail }) => contactEmail },
  { header: 'Officer', value: ({ assignedOfficer }) => assignedOfficer?.name ?? null },
  { header: 'Priority', value: ({ priority }) => priority && PRIORITY_LABELS[priority] },
  { header: 'Final score', value: ({ finalScore }) => finalScore },
  { header: 'Amount awarded', value: ({ awardedMinor }) => amount(awardedMinor) },
  { header: 'Decided (UTC)', value: ({ decidedAt }) => decidedAt },
  { header: 'Decline reason', value: ({ declineReason }) => declineReason },
  { header: 'Updated (UTC)', value: ({ updatedAt }) => updatedAt },
];

/** How every file starts: the names of the columns. */
export const CSV_HEADER = BYTE_ORDER_MARK + toCsvLine(COLUMNS.map(({ header }) => header));

/** The lines for some applications, one for each. */
export function toCsvLines(applications: readonly ExportedApplication[]): string {
  return applications
    .map((application) => toCsvLine(COLUMNS.map(({ value }) => value(application))))
    .join('');
}

function amount(minor: number | null): string | null {
  return minor === null ? null : toAmountText(minor);
}
