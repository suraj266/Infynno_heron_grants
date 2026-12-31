import { createTransport } from 'nodemailer';
import type { EmailConfig } from '../config.js';

/** A server that hangs must not keep a job busy for long. The queue tries again later. */
const CONNECT_TIMEOUT_MS = 10_000;
const SILENCE_TIMEOUT_MS = 30_000;

/** One email to one person. */
export interface EmailMessage {
  to: { name: string; address: string };
  subject: string;
  text: string;
  html: string;
}

/** Sends emails. Tests use one that only remembers them. */
export interface Mailer {
  /** Resolves once the mail server has accepted the email, and throws if it hasn't. */
  send(message: EmailMessage): Promise<void>;
}

/** Creates a mailer that hands every email to an SMTP server. */
export function createMailer({ smtpUrl, from }: Omit<EmailConfig, 'appUrl'>): Mailer {
  const transport = createTransport({
    url: smtpUrl,
    connectionTimeout: CONNECT_TIMEOUT_MS,
    greetingTimeout: CONNECT_TIMEOUT_MS,
    socketTimeout: SILENCE_TIMEOUT_MS,
  });
  return {
    async send(message) {
      try {
        await transport.sendMail({
          ...message,
          from,
          // Keeps programs from answering, such as out-of-office replies.
          headers: { 'Auto-Submitted': 'auto-generated' },
        });
      } catch (error) {
        throw withoutAddress(error);
      }
    },
  };
}

/**
 * The reason without the words of the mail server, which often repeat the address it refused. This
 * error ends up in the logs and in the job queue, and neither should have personal data.
 */
function withoutAddress(error: unknown): Error {
  const { code, responseCode } = error as { code?: string; responseCode?: number };
  const reason = [code, responseCode].filter((part) => part !== undefined).join(' ');
  return new Error(`The mail server didn't accept the email (${reason || 'unknown reason'})`);
}
