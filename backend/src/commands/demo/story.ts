/**
 * What a demo organisation has been through. The stories themselves are in riverbank.ts and
 * northlight.ts, and play-story.ts makes them happen.
 *
 * All days are counted back from the day of the seed, so the demo is always recent. People are named
 * by the first part of their email, such as "reviewer1".
 */
import type { ApplicantType, Priority, Programme, ReviewGroup, RuleCondition } from '@heron/shared';
import type { PdfLayout } from './application-pdf.js';

export interface DemoStory {
  applicants: readonly DemoApplicant[];
  rounds: readonly DemoRound[];
  /** In the order in which they are checked. */
  rules: readonly DemoRule[];
  conflicts: readonly DemoConflict[];
  applications: readonly DemoApplication[];
}

export interface DemoApplicant {
  name: string;
  type: ApplicantType;
  charityNumber?: string;
  email: string;
  /** Left out for those whose bank account is still missing. */
  iban?: string;
}

export interface DemoRound {
  name: string;
  /** In whole pounds or dollars, like every amount in a story. */
  budget: number;
  /** Counted from today: negative for a round that has closed. */
  closesInDays: number;
}

export interface DemoRule {
  name: string;
  /** Left out, the rule is switched on. */
  enabled?: boolean;
  condition: RuleCondition;
  outcome:
    | { type: 'decline'; reason: string }
    | {
        type: 'require_reviews';
        reviews: number;
        group: ReviewGroup;
        people?: readonly string[];
        priority: Priority;
      };
}

/** A reviewer who has something to do with an applicant. */
export interface DemoConflict {
  reviewer: string;
  applicant: string;
  daysAgo: number;
}

/** One application. It goes as far as the story tells, so without any steps it stays Submitted. */
export interface DemoApplication {
  applicant: string;
  round: string;
  title: string;
  programme: Programme;
  amount: number;
  months: number;
  summary: string;
  layout: PdfLayout;
  receivedDaysAgo: number;
  /** Set if a partner system sent it with the demo API key. The same system then pays the grant. */
  externalReference?: string;
  /** The Officer who picks it up. */
  officer?: string;
  /** Why it may go to review although it came in after the round had closed. */
  lateAccepted?: string;
  /** Sent to review by its Officer. The rules decide what happens then. */
  isSent?: boolean;
  /** Who takes a place. Without scores, the review is still pending. */
  reviews?: readonly DemoReview[];
  award?: number;
  /** Why an Officer or Admin declines it, before or after its reviews. */
  declined?: string;
  /** The reference of the payment. */
  paid?: string;
}

export interface DemoReview {
  by: string;
  /** Impact, feasibility and value for money. */
  scores?: readonly [number, number, number];
}
