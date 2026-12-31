import { APPLICANT_TYPE_LABELS, type ApplicantType } from '@heron/shared';
import { HeartHandshake, School, Store, UsersRound, type LucideIcon } from 'lucide-react';
import { Chip } from '../../components/Chip';
import type { Tone } from '../../components/tones';

const LOOKS: Readonly<Record<ApplicantType, { tone: Tone; icon: LucideIcon }>> = {
  charity: { tone: 'pink', icon: HeartHandshake },
  social_enterprise: { tone: 'teal', icon: Store },
  community_group: { tone: 'amber', icon: UsersRound },
  school: { tone: 'blue', icon: School },
};

/** What kind of organisation an applicant is. */
export function ApplicantTypeChip({ type }: { type: ApplicantType }) {
  return (
    <Chip isOutlined {...LOOKS[type]}>
      {APPLICANT_TYPE_LABELS[type]}
    </Chip>
  );
}
