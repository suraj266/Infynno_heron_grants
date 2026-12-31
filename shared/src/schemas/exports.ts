import type { z } from 'zod';
import { listApplicationsSchema } from './applications.js';

/** How long a finished file can be downloaded. */
export const EXPORT_DAYS = 7;

export const EXPORT_STATUSES = ['queued', 'running', 'ready', 'failed'] as const;
export type ExportStatus = (typeof EXPORT_STATUSES)[number];

/**
 * Body of `POST /api/exports`: the same filters and order as the application list, so that the file
 * has what was on the screen.
 */
export const createExportSchema = listApplicationsSchema.omit({ cursor: true, limit: true });
export type CreateExportInput = z.infer<typeof createExportSchema>;

/** A CSV file of applications that a worker writes in the background. */
export interface ApplicationExport {
  id: number;
  status: ExportStatus;
  /** Grows while the file is being written. */
  rowsWritten: number;
  /** The filters in words, such as "Round: Spring 2027". Empty if it has every application. */
  filters: string[];
  createdAt: string;
  finishedAt: string | null;
  /** When the export and its file are deleted. Null until it has finished or failed. */
  expiresAt: string | null;
}
