import type { ApplicationExport, CreateExportInput } from '@heron/shared';
import { AppError, recordNotFound } from '../../errors.js';
import type { Clock } from '../../infrastructure/clock.js';
import type { Database } from '../../infrastructure/database.js';
import type { FileStorage, StoredFile } from '../../infrastructure/file-storage.js';
import { withTransaction } from '../../infrastructure/transaction.js';
import { enqueueJob } from '../../jobs/jobs.repository.js';
import { loadNames } from '../audit/history.repository.js';
import { requireCan, type UserActor } from '../auth/permissions.js';
import { lockOrganisationForShare } from '../organisations/organisations.repository.js';
import { describeFilters, recordsIn } from './describe-filters.js';
import {
  findOwnExport,
  insertExport,
  listOwnExports,
  type StoredExport,
} from './exports.repository.js';

/** How many exports the list shows. Files don't last long, so there are seldom more. */
const MAX_LISTED = 20;

/** Someone waits for the file, so it should be clear within minutes that it won't come. */
const MAX_ATTEMPTS = 4;

/** CSV files of applications. Everyone sees and downloads only the ones they asked for. */
export interface ExportsService {
  /** The newest exports of this person that haven't expired. */
  list(actor: UserActor): Promise<ApplicationExport[]>;
  get(actor: UserActor, exportId: number): Promise<ApplicationExport>;
  /** Asks a worker to write the applications that match, as far as this person may see them. */
  create(actor: UserActor, input: CreateExportInput): Promise<ApplicationExport>;
  /** Opens a finished file. The caller has to read its content to the end, or destroy it. */
  openFile(actor: UserActor, exportId: number): Promise<StoredFile & { filename: string }>;
}

interface ExportsDependencies {
  db: Database;
  storage: FileStorage;
  clock: Clock;
}

/** Creates the exports service. */
export function createExportsService({ db, storage, clock }: ExportsDependencies): ExportsService {
  /** Someone else's export gets the same answer as one that doesn't exist or has expired. */
  async function requireOwn(actor: UserActor, exportId: number): Promise<StoredExport> {
    requireCan(actor, 'applications.export');
    const found = await findOwnExport(db, actor, exportId, clock());
    if (!found) throw recordNotFound('export');
    return found;
  }

  async function get(actor: UserActor, exportId: number): Promise<ApplicationExport> {
    const own = await requireOwn(actor, exportId);
    const toAnswer = await prepareAnswers(db, actor, [own]);
    return toAnswer(own);
  }

  return {
    get,

    async list(actor) {
      requireCan(actor, 'applications.export');
      const own = await listOwnExports(db, actor, { now: clock(), limit: MAX_LISTED });
      return own.map(await prepareAnswers(db, actor, own));
    },

    async create(actor, input) {
      requireCan(actor, 'applications.export');
      const { organisationId } = actor;
      const exportId = await withTransaction(db, async (tx) => {
        await lockOrganisationForShare(tx, organisationId);
        const id = await insertExport(tx, actor, input);
        await enqueueJob(tx, {
          queue: 'export',
          payload: { organisationId, exportId: id },
          maxAttempts: MAX_ATTEMPTS,
        });
        return id;
      });
      return get(actor, exportId);
    },

    async openFile(actor, exportId) {
      const { status, storageKey } = await requireOwn(actor, exportId);
      if (status !== 'ready' || storageKey === null) {
        throw new AppError('conflict', 'export_not_ready', 'This file is not ready to download');
      }
      return { ...(await storage.open(storageKey)), filename: `applications-${exportId}.csv` };
    },
  };
}

/** Loads the names that the filters of these exports mention, for turning each into an answer. */
async function prepareAnswers(
  db: Database,
  { organisationId }: UserActor,
  stored: readonly StoredExport[],
): Promise<(own: StoredExport) => ApplicationExport> {
  const records = stored.flatMap(({ filters }) => recordsIn(filters));
  const findName = await loadNames(db, organisationId, records);
  return ({ id, status, rowsWritten, filters, createdAt, finishedAt, expiresAt }) => ({
    id,
    status,
    rowsWritten,
    filters: describeFilters(filters, findName),
    createdAt,
    finishedAt,
    expiresAt,
  });
}
