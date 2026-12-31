import {
  canProcessApplications,
  type ApplicationDetail,
  type ApplicationFilterOptions,
  type ApplicationList,
  type AssignApplicationInput,
  type ListApplicationsInput,
  type Page,
  type PagingInput,
  type PickUpApplicationInput,
  type UpdateApplicationInput,
} from '@heron/shared';
import { invalidFields } from '../../errors.js';
import type { Database } from '../../infrastructure/database.js';
import type { FileStorage, StoredFile } from '../../infrastructure/file-storage.js';
import { toPage } from '../../infrastructure/keyset.js';
import { startOfDay, startOfNextDay } from '../../infrastructure/local-time.js';
import type { Logger } from '../../infrastructure/logger.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { hasApplicant } from '../applicants/applicants.repository.js';
import { changesBetween } from '../audit/record-audit.js';
import { requireCan, type Actor, type ApiKeyActor, type UserActor } from '../auth/permissions.js';
import { lockOrganisationForShare } from '../organisations/organisations.repository.js';
import { lockUser } from '../users/users.repository.js';
import { requireVisible } from './application-access.js';
import { lockForChange, recordUpdate, type ChangeRequest } from './application-changes.js';
import { positionOf, readChangePosition, readPosition } from './application-cursor.js';
import { getApplicationDetail } from './application-detail.js';
import {
  countApplications,
  getFilterOptions,
  listApplications,
  type ApplicationFilter,
} from './application-list.repository.js';
import { getDocument, updateApplication } from './applications.repository.js';
import { changeState } from './change-state.js';
import {
  listChangedApplications,
  type ChangedApplication,
  type ChangeFilter,
} from './changed-applications.repository.js';
import { uploadApplication, type ApplicationUpload } from './upload-application.js';

/** Which part of the changes to read. */
export type ListChangedInput = ChangeFilter & PagingInput;

/** Grant applications: uploading and finding them, and who checks and corrects them. */
export interface ApplicationsService {
  /** One page of the applications this actor may see. The dates are days in `timezone`. */
  list(actor: Actor, input: ListApplicationsInput, timezone: string): Promise<ApplicationList>;
  /** One page of what changed, oldest change first, for a partner that keeps a copy up to date. */
  listChanged(actor: Actor, input: ListChangedInput): Promise<Page<ChangedApplication>>;
  /** What that list can be filtered by, besides the fixed lists that everyone knows. */
  getFilterOptions(actor: Actor): Promise<ApplicationFilterOptions>;
  get(actor: Actor, applicationId: number): Promise<ApplicationDetail>;
  /** Opens the uploaded PDF. The caller has to read its content to the end, or destroy it. */
  openDocument(actor: Actor, applicationId: number): Promise<StoredFile & { filename: string }>;
  upload(actor: Actor, upload: ApplicationUpload, requestId: string): Promise<ApplicationDetail>;
  /** The same for a partner, who also has to know whether this upload had arrived before. */
  uploadFromPartner(
    actor: ApiKeyActor,
    upload: ApplicationUpload,
    requestId: string,
  ): Promise<{ application: ApplicationDetail; isNew: boolean }>;
  /** Corrects values, links the application to an applicant, or both. */
  update(
    actor: Actor,
    applicationId: number,
    input: UpdateApplicationInput,
    requestId: string,
  ): Promise<ApplicationDetail>;
  /** Makes the caller responsible for a Submitted application, which moves it to Eligibility. */
  pickUp(
    actor: UserActor,
    applicationId: number,
    input: PickUpApplicationInput,
    requestId: string,
  ): Promise<ApplicationDetail>;
  /** Makes someone else responsible, before or during Eligibility. */
  assign(
    actor: Actor,
    applicationId: number,
    input: AssignApplicationInput,
    requestId: string,
  ): Promise<ApplicationDetail>;
}

interface ApplicationsDependencies {
  db: Database;
  storage: FileStorage;
  logger: Logger;
}

/** Creates the applications service. */
export function createApplicationsService(
  dependencies: ApplicationsDependencies,
): ApplicationsService {
  const { db, storage } = dependencies;

  /** Picking up and assigning are the same change: someone becomes responsible. */
  function putInCharge(request: ChangeRequest, officerId: number): Promise<ApplicationDetail> {
    const { actor, applicationId } = request;
    return withTransaction(db, async (tx) => {
      // Locks are taken in the same order everywhere: organisation, user, application. In another
      // order, two changes could each hold what the other one waits for.
      await lockOrganisationForShare(tx, actor.organisationId);
      const officer = await lockUser(tx, actor.organisationId, officerId);
      const application = await lockForChange(tx, request);
      if (!officer || !canProcessApplications(officer)) {
        throw invalidFields({ officerId: 'Choose an active user who may process applications' });
      }
      if (application.assignedOfficerId === officerId) {
        throw invalidFields({ officerId: 'This application is already assigned to them' });
      }

      const fields = { assignedOfficerId: officerId };
      const changes = {
        assignedOfficerId: { from: application.assignedOfficerId, to: officerId },
      };
      if (application.state === 'submitted') {
        await changeState(tx, application, { to: 'eligibility', fields, changes }, request);
      } else {
        await updateApplication(tx, actor.organisationId, applicationId, fields);
        await recordUpdate(tx, request, changes);
      }
      return getApplicationDetail(tx, actor, applicationId);
    });
  }

  return {
    async list(actor, { cursor, limit, sort, direction, ...input }, timezone) {
      const filter = toFilter(input, timezone);
      const after = cursor === undefined ? undefined : readPosition(cursor, sort);
      const [items, total] = await Promise.all([
        listApplications(db, actor, filter, { sort, direction, after, limit: limit + 1 }),
        countApplications(db, actor, filter),
      ]);
      return { ...toPage(items, limit, (item) => positionOf(item, sort)), total };
    },

    async listChanged(actor, { cursor, limit, ...filter }) {
      requireCan(actor, 'applications.view_all');
      const after = cursor === undefined ? undefined : readChangePosition(cursor);
      const items = await listChangedApplications(db, actor, filter, { after, limit: limit + 1 });
      return toPage(items, limit, (item) => positionOf(item, 'updated'));
    },

    getFilterOptions({ organisationId }) {
      return getFilterOptions(db, organisationId);
    },

    async get(actor, applicationId) {
      await requireVisible(db, actor, applicationId);
      return getApplicationDetail(db, actor, applicationId);
    },

    async openDocument(actor, applicationId) {
      await requireVisible(db, actor, applicationId);
      const { storageKey, filename } = await getDocument(db, actor.organisationId, applicationId);
      return { ...(await storage.open(storageKey)), filename };
    },

    async upload(actor, upload, requestId) {
      const { id } = await uploadApplication(dependencies, actor, upload, requestId);
      return getApplicationDetail(db, actor, id);
    },

    async uploadFromPartner(actor, upload, requestId) {
      const { id, isNew } = await uploadApplication(dependencies, actor, upload, requestId);
      return { application: await getApplicationDetail(db, actor, id), isNew };
    },

    update(actor, applicationId, { version, ...values }, requestId) {
      const { organisationId } = actor;
      const request: ChangeRequest = { action: 'edit', actor, applicationId, version, requestId };
      return withTransaction(db, async (tx) => {
        await lockOrganisationForShare(tx, organisationId);
        const application = await lockForChange(tx, request);
        const changes = changesBetween(application, values);
        if (changes) {
          await requireApplicant(tx, organisationId, values.applicantId);
          await updateApplication(tx, organisationId, applicationId, values);
          await recordUpdate(tx, request, changes);
        }
        return getApplicationDetail(tx, actor, applicationId);
      });
    },

    pickUp(actor, applicationId, { version }, requestId) {
      return putInCharge(
        { action: 'pick_up', actor, applicationId, version, requestId },
        actor.userId,
      );
    },

    assign(actor, applicationId, { version, officerId }, requestId) {
      return putInCharge({ action: 'assign', actor, applicationId, version, requestId }, officerId);
    },
  };
}

async function requireApplicant(
  db: Database,
  organisationId: number,
  applicantId: number | null | undefined,
): Promise<void> {
  if (typeof applicantId !== 'number') return;
  if (!(await hasApplicant(db, organisationId, applicantId))) {
    throw invalidFields({ applicantId: 'Choose an applicant from the list' });
  }
}

/** Turns the filters of the list, whose dates are days in `timezone`, into what a query needs. */
export function toFilter(
  {
    receivedFrom,
    receivedTo,
    ...filter
  }: Omit<ListApplicationsInput, 'cursor' | 'limit' | 'sort' | 'direction'>,
  timezone: string,
): ApplicationFilter {
  return {
    ...filter,
    receivedFrom: receivedFrom === undefined ? undefined : startOfDay(receivedFrom, timezone),
    receivedBefore: receivedTo === undefined ? undefined : startOfNextDay(receivedTo, timezone),
  };
}
