import type { EmailMessage, Mailer } from '../../src/infrastructure/mailer.js';

/** A mailer for tests, with a look at what it was given. */
export interface MemoryMailer extends Mailer {
  readonly sent: readonly EmailMessage[];
}

/** Remembers emails instead of sending them. */
export function createMemoryMailer(): MemoryMailer {
  const sent: EmailMessage[] = [];
  return {
    sent,
    send(message) {
      sent.push(message);
      return Promise.resolve();
    },
  };
}
