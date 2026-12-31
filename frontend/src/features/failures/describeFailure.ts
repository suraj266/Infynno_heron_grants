import type { ProcessingFailure } from '@heron/shared';
import { EMAIL_LABELS, WEBHOOK_EVENT_LABELS } from '../../lib/labels';
import { applicationPath } from '../applications/listAddress';

interface FailureDescription {
  title: string;
  /** What else helps to recognise it. */
  detail: string;
  /** The page of what it is about, if there is one. */
  to?: string;
}

/** What failed, in words. */
export function describeFailure(failure: ProcessingFailure): FailureDescription {
  switch (failure.kind) {
    case 'pdf': {
      const { id, name } = failure.application;
      return { title: name, detail: `Application ${id}`, to: applicationPath(id) };
    }
    case 'email': {
      const { type, recipient, application, applicant } = failure;
      const about = application?.name ?? applicant?.name;
      return {
        title: `To ${recipient.name}`,
        detail: [EMAIL_LABELS[type], about].filter(Boolean).join(': '),
        to: application ? applicationPath(application.id) : undefined,
      };
    }
    case 'webhook': {
      const { event, url, application } = failure;
      return {
        title: application.name,
        detail: `${WEBHOOK_EVENT_LABELS[event]}, to ${url}`,
        to: applicationPath(application.id),
      };
    }
    case 'export':
      return { title: `Export ${failure.id}`, detail: `For ${failure.requestedBy.name}` };
  }
}
