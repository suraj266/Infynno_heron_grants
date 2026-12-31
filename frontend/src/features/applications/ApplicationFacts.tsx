import { APPLICANT_TYPE_LABELS, type ApplicationDetail } from '@heron/shared';
import { Building2, CalendarRange, Clock, Flag, Hash, Star, UserRound } from 'lucide-react';
import { DescriptionList, type Description } from '../../components/DescriptionList';
import { PersonLabel } from '../../components/PersonLabel';
import { PriorityBadge } from '../../components/PriorityBadge';
import { formatDateTime } from '../../lib/dates';
import { useCurrentUser } from '../auth/currentUser';
import { useOrganisationTime } from '../auth/useOrganisationTime';

/** What is known about an application besides the values from its PDF. */
export function ApplicationFacts({ application }: { application: ApplicationDetail }) {
  const { receivedAt, isLate, roundClosesAt } = application;
  const { timezone } = useCurrentUser();
  const organisationTime = useOrganisationTime();
  const received = formatDateTime(receivedAt, timezone);
  const receipt = isLate
    ? `${received}. The round closed on ${organisationTime(roundClosesAt)}.`
    : received;

  return <DescriptionList items={describe(application, receipt)} />;
}

/** What doesn't exist yet is left out, unless someone still has to see to it. */
function describe(application: ApplicationDetail, receipt: string): Description[] {
  const { applicant, assignedOfficer, priority, finalScore, externalReference } = application;

  const facts: Description[] = [
    { icon: Hash, label: 'Number', value: application.id },
    {
      icon: Building2,
      label: 'Applicant',
      value: applicant
        ? `${applicant.name} (${APPLICANT_TYPE_LABELS[applicant.type].toLowerCase()})`
        : 'Not linked yet',
    },
    { icon: CalendarRange, label: 'Round', value: application.round.name },
    { icon: Clock, label: 'Received', value: receipt },
    {
      icon: UserRound,
      label: 'Officer',
      value: assignedOfficer ? <PersonLabel name={assignedOfficer.name} /> : 'Nobody yet',
    },
  ];
  if (priority) {
    facts.push({ icon: Flag, label: 'Priority', value: <PriorityBadge priority={priority} /> });
  }
  if (finalScore !== null) facts.push({ icon: Star, label: 'Score', value: finalScore });
  if (externalReference !== null) {
    facts.push({ icon: Hash, label: 'Reference', value: externalReference });
  }
  return facts;
}
