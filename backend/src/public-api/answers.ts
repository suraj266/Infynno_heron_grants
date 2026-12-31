/** Turns what the services return into what partners get, field by field, so nothing else leaks. */
import type { ApplicationDetail, Round } from '@heron/shared';
import type { ChangedApplication } from '../features/applications/changed-applications.repository.js';
import type { PublicApplication, PublicRoundList } from './schemas.js';

/** An application from the list of changes. */
export function toPublicApplication(application: ChangedApplication): PublicApplication {
  const { currency } = application.round;
  const toAmount = (minor: number | null) => (minor === null ? null : { minor, currency });
  return {
    id: application.id,
    external_reference: application.externalReference,
    round_id: application.round.id,
    state: application.state,
    late: application.isLate,
    received_at: application.receivedAt,
    updated_at: application.updatedAt,
    applicant_name: application.applicantName,
    project_title: application.projectTitle,
    programme: application.programme,
    amount_requested: toAmount(application.amountRequestedMinor),
    final_score: application.finalScore,
    awarded_amount: toAmount(application.awardedMinor),
  };
}

/** The same application from a service that returns everything about it. */
export function detailToPublic(detail: ApplicationDetail): PublicApplication {
  return toPublicApplication({ ...detail, awardedMinor: detail.decision?.awardedMinor ?? null });
}

/** A round, with only what a partner needs to choose one. */
export function toPublicRound(round: Round): PublicRoundList['data'][number] {
  return {
    id: round.id,
    name: round.name,
    currency: round.currency,
    closes_at: round.closesAt,
    closed: round.isClosed,
  };
}
