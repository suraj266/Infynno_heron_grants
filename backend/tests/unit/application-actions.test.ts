import { APPLICATION_STATES, ROLE_PERMISSIONS, WORKFLOW_ACTIONS } from '@heron/shared';
import { describe, expect, it } from 'vitest';
import {
  availableActions,
  requirePossible,
  type ApplicationSituation,
} from '../../src/features/applications/application-actions.js';
import type { Actor } from '../../src/features/auth/permissions.js';

/** Nothing but a permission is missing for any of the steps. */
const READY: Omit<ApplicationSituation, 'state'> = {
  processingStatus: 'done',
  assignedOfficerId: 1,
  applicantId: 1,
  amountRequestedMinor: 100,
  programme: 'community',
  isLate: false,
  isLateAccepted: false,
};

const REVIEWER: Actor = {
  type: 'user',
  organisationId: 1,
  userId: 1,
  role: 'reviewer',
  permissions: ROLE_PERMISSIONS.reviewer,
};

describe.each(APPLICATION_STATES)('while an application is %s', (state) => {
  it('someone without the permissions is offered no step, and refused every one', () => {
    const application = { ...READY, state };
    expect(availableActions(application, REVIEWER)).toEqual([]);
    for (const action of WORKFLOW_ACTIONS) {
      expect(() => {
        requirePossible(action, application, REVIEWER);
      }).toThrow(expect.objectContaining({ kind: 'forbidden', code: 'not_allowed' }));
    }
  });
});
