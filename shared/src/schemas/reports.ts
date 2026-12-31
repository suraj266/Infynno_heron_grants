import { z } from 'zod';
import type { ApplicationState, Programme } from '../enums.js';
import type { Page } from '../paging.js';
import { dateSchema, pagingSchema, type NamedRecord } from './common.js';

/**
 * Days in the organisation's timezone, both included. Everyone who looks at a report must see the
 * same totals, so it doesn't use the timezone of the person (docs/01-requirements.md, choice 17).
 */
const periodSchema = z.object({ from: dateSchema.optional(), to: dateSchema.optional() });

/** Query of the reports that have only a period to choose. */
export const reportPeriodSchema = periodSchema;
export type ReportPeriod = z.infer<typeof reportPeriodSchema>;

/** Query of `GET /api/reports/ranking`. The period is about when applications were received. */
export const rankingSchema = pagingSchema.extend({
  ...periodSchema.shape,
  round: z.coerce.number('Choose a round').int().positive(),
});
export type RankingInput = z.infer<typeof rankingSchema>;

/** One application in the ranking of a round. */
export interface RankedApplication {
  /** Equal scores share a rank, and the next one skips as many: 1, 1, 3. */
  rank: number;
  id: number;
  applicantName: string | null;
  projectTitle: string | null;
  programme: Programme | null;
  state: ApplicationState;
  /** With two decimals, such as "7.50". */
  finalScore: string;
  /** How many reviews the score is the average of. */
  reviews: number;
  amountRequestedMinor: number | null;
  awardedMinor: number | null;
}

/** `GET /api/reports/ranking`: every application of a round with a final score, the best first. */
export interface Ranking extends Page<RankedApplication> {
  round: NamedRecord & { currency: string };
  /** How many applications the whole ranking has. */
  total: number;
  /**
   * How many of those are left out for this person, who has a conflict of interest with the
   * applicant. They keep their ranks, so that everyone sees the same rank for the others.
   */
  leftOut: number;
}

/** What was awarded, and how much of it has been paid. */
export interface AwardTotals {
  awardedMinor: number;
  disbursedMinor: number;
}

/** What one round has spent of its budget. */
export interface RoundBudget extends AwardTotals {
  round: NamedRecord & { currency: string };
  budgetMinor: number;
  /** Only those with an award in the period. */
  programmes: (AwardTotals & { programme: Programme })[];
}

/** `GET /api/reports/budget`: every round, for awards made in the period. */
export type BudgetReport = RoundBudget[];

/** `GET /api/reports/decision-time`: for applications awarded or declined in the period. */
export interface DecisionTimeReport {
  decided: number;
  /** From received to decision. Null if nothing was decided. */
  averageDays: number | null;
}

/** `GET /api/reports/pending-reviews`: for places taken in the period, the most first. */
export type PendingReviewsReport = { reviewer: NamedRecord; pending: number }[];
