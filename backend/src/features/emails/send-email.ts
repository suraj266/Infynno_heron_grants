import type { Database } from '../../infrastructure/database.js';
import type { Mailer } from '../../infrastructure/mailer.js';
import type { JobHandler } from '../../jobs/process-job.js';
import { findUsers } from '../users/users.repository.js';
import { composeEmail } from './compose-email.js';
import { emailJobSchema } from './queue-emails.js';
import { renderEmail } from './render-email.js';

/** Mail servers answer within a second or so, and limit how much they take at the same time. */
const CONCURRENCY = 3;

interface EmailDependencies {
  db: Database;
  mailer: Mailer;
  /** Where people open the app. */
  appUrl: string;
}

/** Sends the emails that wait, and drops those that no longer make sense. */
export function createEmailHandler({ db, mailer, appUrl }: EmailDependencies): JobHandler {
  return {
    concurrency: CONCURRENCY,

    async run(job) {
      const email = emailJobSchema.parse(job.payload);
      const [recipient] = await findUsers(db, email.organisationId, [email.userId]);
      if (recipient?.deactivatedAt !== null) return;
      const content = await composeEmail(db, email, recipient);
      if (!content) return;
      await mailer.send({
        to: { name: recipient.name, address: recipient.email },
        ...renderEmail(content, { name: recipient.name, appUrl }),
      });
    },
  };
}
