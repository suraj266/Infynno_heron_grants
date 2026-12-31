/** Names that the pages show, and that the history and emails write too. */
import type {
  ApplicantType,
  ApplicationState,
  Currency,
  Priority,
  Programme,
  ReviewGroup,
} from './enums.js';

/** What each kind of applicant is called on screen. */
export const APPLICANT_TYPE_LABELS: Readonly<Record<ApplicantType, string>> = {
  charity: 'Charity',
  social_enterprise: 'Social enterprise',
  community_group: 'Community group',
  school: 'School',
};

/** What each state of an application is called on screen. */
export const STATE_LABELS: Readonly<Record<ApplicationState, string>> = {
  submitted: 'Submitted',
  eligibility: 'Eligibility',
  in_review: 'In review',
  scored: 'Scored',
  awarded: 'Awarded',
  declined: 'Declined',
  disbursed: 'Disbursed',
};

/** What each programme is called on screen. */
export const PROGRAMME_LABELS: Readonly<Record<Programme, string>> = {
  education: 'Education',
  health: 'Health',
  environment: 'Environment',
  arts_culture: 'Arts and culture',
  community: 'Community',
  other: 'Other',
};

/** What each priority is called on screen. */
export const PRIORITY_LABELS: Readonly<Record<Priority, string>> = {
  low: 'Low',
  normal: 'Normal',
  high: 'High',
  urgent: 'Urgent',
};

/**
 * The sign of each currency, for choosing one. Several countries have dollars, so those say which.
 * Amounts get theirs from `formatMoney`.
 */
export const CURRENCY_SYMBOLS: Readonly<Record<Currency, string>> = {
  AUD: 'A$',
  CAD: 'CA$',
  CHF: 'Fr.',
  DKK: 'kr',
  EUR: '€',
  GBP: '£',
  INR: '₹',
  NOK: 'kr',
  NZD: 'NZ$',
  SEK: 'kr',
  USD: 'US$',
  ZAR: 'R',
};

/** Who a rule asks for reviews, as it is called on screen. */
export const REVIEW_GROUP_LABELS: Readonly<Record<ReviewGroup, string>> = {
  reviewers: 'All Reviewers',
  admins: 'All Admins',
  users: 'Named people',
};
