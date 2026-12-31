import type { AuditAction, HistoryEntry } from '@heron/shared';
import { describeValue } from './describeChange';

/**
 * What someone did, to be read after their name: "Tom Whitfield" + "changed a round". Some actions
 * need the changes to say it well.
 */
const SENTENCES: Readonly<Record<AuditAction, string | ((entry: HistoryEntry) => string)>> = {
  'api_key.created': 'created an API key',
  'api_key.revoked': 'revoked an API key',
  'applicant.bank_account_changed': 'saved a bank account',
  'applicant.created': 'added an applicant',
  'applicant.updated': 'changed an applicant',
  'application.bank_account_viewed': 'looked at the bank account',
  'application.late_accepted': 'accepted the application although it was late',
  'application.read': 'read the PDF',
  'application.reading_failed': "couldn't read the PDF",
  'application.reading_restarted': 'had the PDF read again',
  'application.reviewer_added': 'added someone who can review the application',
  'application.status_changed': describeMove,
  'application.updated': ({ changes }) =>
    'assignedOfficerId' in changes ? 'assigned the application' : 'corrected the application',
  'application.uploaded': 'uploaded the application',
  'comment.added': 'commented on the application',
  'conflict.declared': 'declared a conflict of interest',
  'conflict.removed': 'removed a conflict of interest',
  'review.moved': 'moved a review to someone else',
  'review.submitted': 'submitted a review',
  'review.taken': 'took a review place',
  'review.voided': 'cancelled a review',
  'round.created': 'added a round',
  'round.updated': 'changed a round',
  'rule.created': 'added a review rule',
  'rule.deleted': 'deleted a review rule',
  'rule.moved': 'moved a review rule to another place in the order',
  'rule.updated': 'changed a review rule',
  'settings.updated': 'changed the settings',
  'user.created': 'added a user',
  'user.deactivated': 'deactivated a user',
  'user.email_resent': 'had an email sent again',
  'user.export_restarted': 'had an export written again',
  'user.password_changed': 'changed their password',
  'user.reactivated': 'reactivated a user',
  'user.updated': 'changed a user',
  'webhook.created': 'added a webhook',
  'webhook.deleted': 'deleted a webhook',
  'webhook.resent': 'sent an event to a webhook again',
  'webhook.updated': 'changed a webhook',
};

/** What happened in an entry, in words. It has no capital, because it follows a name. */
export function describeAction(entry: HistoryEntry): string {
  const sentence = SENTENCES[entry.action];
  return typeof sentence === 'string' ? sentence : sentence(entry);
}

/** Most moves have a better name than the state they lead to. */
function describeMove({ changes: { state, rule } }: HistoryEntry): string {
  switch (state?.to) {
    case 'in_review':
      return state.from === 'scored'
        ? 'moved the application back to review'
        : 'sent the application to review';
    case 'scored':
      return 'completed the reviews of the application';
    case 'awarded':
      return 'awarded the grant';
    case 'declined':
      // Sending it to review is what the person did. The rest was up to the organisation's rules.
      return rule
        ? 'sent the application to review, where a rule declined it'
        : 'declined the application';
    case 'disbursed':
      return 'recorded the payment';
    default:
      return `moved the application to ${describeValue('state', state?.to, null)}`;
  }
}
