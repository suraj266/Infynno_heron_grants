import { z } from 'zod';
import { APPLICANT_TYPES, type ApplicantType } from '../enums.js';
import { isValidIban, normaliseIban } from '../iban.js';
import { nameSchema, pagingSchema, versionSchema } from './common.js';

/** An organisation that applies for grants, from `GET /api/applicants`. */
export interface Applicant {
  id: number;
  name: string;
  type: ApplicantType;
  /**
   * That there is a bank account, and who saved it when. Never the account itself, or even its
   * last digits (docs/decisions/012-bank-accounts.md).
   */
  bankAccount: { savedAt: string; savedBy: string } | null;
  version: number;
}

const applicantTypeSchema = z.enum(APPLICANT_TYPES, 'Choose a type');

/** Query of `GET /api/applicants`. Sorted by name. */
export const listApplicantsSchema = pagingSchema.extend({
  /** Part of the name. */
  search: z.string().trim().max(200).optional(),
});
export type ListApplicantsInput = z.infer<typeof listApplicantsSchema>;

/** Body of `POST /api/applicants`. */
export const createApplicantSchema = z.object({ name: nameSchema, type: applicantTypeSchema });
export type CreateApplicantInput = z.infer<typeof createApplicantSchema>;

/** Body of `PATCH /api/applicants/{id}`. Only what is sent is changed. */
export const updateApplicantSchema = z.object({
  version: versionSchema,
  name: nameSchema.optional(),
  type: applicantTypeSchema.optional(),
});
export type UpdateApplicantInput = z.infer<typeof updateApplicantSchema>;

/** Body of `PUT /api/applicants/{id}/bank-account`. */
export const saveBankAccountSchema = z.object({
  iban: z
    .string()
    .max(100, 'Enter a valid IBAN')
    .transform(normaliseIban)
    .refine(isValidIban, 'Enter a valid IBAN. Check for a missing or swapped digit'),
});
export type SaveBankAccountInput = z.infer<typeof saveBankAccountSchema>;
