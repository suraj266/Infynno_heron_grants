import type { ApplicationState, Programme } from '../enums.js';

/** How many applications were received in one month. */
export interface MonthCount {
  /** Such as "2026-12". */
  month: string;
  count: number;
}

/**
 * `GET /api/dashboard/applications`: how many applications this person can see. Someone with a
 * conflict of interest doesn't see those of that applicant, so they aren't counted for them either.
 */
export interface ApplicationNumbers {
  /** Every state, also those without applications. */
  byState: Record<ApplicationState, number>;
  /** Every programme. An application has none until its PDF is read or someone chooses it. */
  byProgramme: Record<Programme, number>;
  /** The last months by the organisation's clock, the oldest first. The last one isn't over yet. */
  receivedByMonth: MonthCount[];
}

/** `GET /api/dashboard/reviews`: the reviews of the person who asks. */
export interface ReviewNumbers {
  /** They took a place and still have to give their scores. */
  pending: number;
  submitted: number;
}
