import { z } from 'zod';
import { idSchema, type NamedRecord } from './common.js';

/** A conflict of interest that someone declared, from `GET /api/conflicts`. */
export interface Conflict {
  applicant: NamedRecord;
  declaredAt: string;
}

/** Body of `POST /api/conflicts`. People only declare their own. */
export const declareConflictSchema = z.object({ applicantId: idSchema });
export type DeclareConflictInput = z.infer<typeof declareConflictSchema>;

/** Query of `GET /api/conflicts/applicants`, which returns the first few matches by name. */
export const searchApplicantNamesSchema = z.object({ search: z.string().trim().max(200) });
export type SearchApplicantNamesInput = z.infer<typeof searchApplicantNamesSchema>;
