import type { NewJob } from '../../jobs/jobs.repository.js';
import type { ExportKey } from './exports.repository.js';

/** Someone waits for the file, so it should be clear within minutes that it won't come. */
const MAX_ATTEMPTS = 4;

/** The job that writes the file of an export. */
export function exportJob({ organisationId, exportId }: ExportKey): NewJob {
  return { queue: 'export', payload: { organisationId, exportId }, maxAttempts: MAX_ATTEMPTS };
}
