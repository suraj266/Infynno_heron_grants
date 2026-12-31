import type {
  ApplicationDetail,
  ApplicationList,
  ApplicationListItem,
  ExtractedValue,
  ExtractedValues,
  Round,
} from '@heron/shared';

/** A round that is open on the day these tests take place, 30 December 2026. */
export const springRound: Round = {
  id: 3,
  name: 'Spring 2027',
  currency: 'GBP',
  budgetMinor: 25_000_000,
  awardedMinor: 0,
  closesOn: '2027-01-31',
  closesTime: '17:00',
  closesAt: '2027-01-31T17:00:00.000Z',
  isClosed: false,
  version: 1,
};

/** A round that has closed. */
export const winterRound: Round = {
  ...springRound,
  id: 2,
  name: 'Winter 2026',
  closesOn: '2026-12-18',
  closesAt: '2026-12-18T17:00:00.000Z',
  isClosed: true,
};

/** A value as it was read from a PDF. */
export function read<Value>(
  value: Value,
  { confidence = 0.95, warning = null }: { confidence?: number; warning?: string | null } = {},
): ExtractedValue<Value> {
  return {
    value,
    confidence,
    sourceText: value === null ? null : `Form: ${String(value)}`,
    warning,
  };
}

const extracted: ExtractedValues = {
  applicantName: read('Harbour Youth Trust'),
  charityNumber: read('1123581'),
  projectTitle: read('Reading buddies'),
  amountRequestedMinor: read(1_250_000),
  projectStartDate: read('2027-04-12'),
  durationMonths: read(12),
  contactEmail: read('grants@harbour.example'),
  programme: read('education'),
};

/** An application that was read well and nobody has picked up. Each test says what differs. */
export function anApplication(differences: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return {
    id: 12,
    round: { id: springRound.id, name: springRound.name, currency: 'GBP' },
    state: 'submitted',
    processingStatus: 'done',
    receivedAt: '2026-12-28T20:30:00.000Z',
    isLate: false,
    assignedOfficer: null,
    priority: null,
    finalScore: null,
    updatedAt: '2026-12-29T10:00:00.000Z',
    applicantName: 'Harbour Youth Trust',
    charityNumber: '1123581',
    projectTitle: 'Reading buddies',
    amountRequestedMinor: 1_250_000,
    projectStartDate: '2027-04-12',
    durationMonths: 12,
    contactEmail: 'grants@harbour.example',
    programme: 'education',
    version: 1,
    externalReference: null,
    applicant: null,
    document: { filename: 'harbour.pdf', sizeBytes: 184_320 },
    extracted,
    processingError: null,
    roundClosesAt: springRound.closesAt,
    lateAccepted: null,
    beforeReview: [],
    sentToReview: null,
    decidingRule: null,
    reviewPlan: null,
    reviews: [],
    decision: null,
    payment: null,
    actions: ['pick_up'],
    ...differences,
  };
}

/** An application whose PDF is still being read, so that nothing is known about it yet. */
export function anUnreadApplication(
  differences: Partial<ApplicationDetail> = {},
): ApplicationDetail {
  return anApplication({
    processingStatus: 'processing',
    applicantName: null,
    charityNumber: null,
    projectTitle: null,
    amountRequestedMinor: null,
    projectStartDate: null,
    durationMonths: null,
    contactEmail: null,
    programme: null,
    extracted: null,
    actions: [],
    ...differences,
  });
}

/** One page of the list. */
export function aList(
  items: ApplicationListItem[],
  { nextCursor = null, count = items.length }: { nextCursor?: string | null; count?: number } = {},
): ApplicationList {
  return { items, nextCursor, total: { count, isExact: count < 10_000 } };
}
