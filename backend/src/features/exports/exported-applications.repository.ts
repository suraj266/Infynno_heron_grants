/** SQL for the applications in a CSV file, which are those of the application list. */
import type { ApplicationListItem } from '@heron/shared';
import type { Database } from '../../infrastructure/database.js';
import {
  listApplicationRows,
  toListItem,
  withListColumns,
  type ApplicationFilter,
  type ListRange,
} from '../applications/application-list.repository.js';
import type { Actor } from '../auth/permissions.js';

/** A row of the application list, and what only the file shows. */
export interface ExportedApplication extends ApplicationListItem {
  externalReference: string | null;
  /** The name of the applicant that an Officer linked it to. */
  linkedApplicant: string | null;
  charityNumber: string | null;
  projectStartDate: string | null;
  durationMonths: number | null;
  contactEmail: string | null;
  awardedMinor: number | null;
  decidedAt: string | null;
  declineReason: string | null;
}

/** The same applications as in the list, in the same order. */
export async function listExportedApplications(
  db: Database,
  actor: Actor,
  filter: ApplicationFilter,
  range: ListRange,
): Promise<ExportedApplication[]> {
  const rows = await listApplicationRows(db, actor, filter, range, (applications) =>
    withListColumns(applications)
      .leftJoin('applicants as applicant', (join) =>
        join
          .onRef('applicant.org_id', '=', 'applications.org_id')
          .onRef('applicant.id', '=', 'applications.applicant_id'),
      )
      .select([
        'applications.external_reference',
        'applicant.name as linked_applicant',
        'applications.charity_number',
        'applications.project_start_date',
        'applications.duration_months',
        'applications.contact_email',
        'applications.awarded_minor',
        'applications.decided_at',
        'applications.decline_reason',
      ]),
  );
  return rows.map((row) => ({
    ...toListItem(row),
    externalReference: row.external_reference,
    linkedApplicant: row.linked_applicant,
    charityNumber: row.charity_number,
    projectStartDate: row.project_start_date,
    durationMonths: row.duration_months,
    contactEmail: row.contact_email,
    awardedMinor: row.awarded_minor,
    decidedAt: row.decided_at?.toISOString() ?? null,
    declineReason: row.decline_reason,
  }));
}
