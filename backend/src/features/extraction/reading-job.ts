import type { NewJob } from '../../jobs/jobs.repository.js';
import type { ApplicationKey } from './extraction.repository.js';

/**
 * Only failures that may pass are tried again, such as a file storage that is away. Five attempts
 * cover about 13 minutes, and then people can enter the values themselves.
 */
const MAX_ATTEMPTS = 5;

/** The job that reads the PDF of an application. */
export function readingJob({ organisationId, applicationId }: ApplicationKey): NewJob {
  return {
    queue: 'extraction',
    payload: { organisationId, applicationId },
    maxAttempts: MAX_ATTEMPTS,
  };
}
