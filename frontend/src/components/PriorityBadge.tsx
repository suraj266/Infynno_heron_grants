import { type Priority, PRIORITY_LABELS } from '@heron/shared';
import { ChevronDown, ChevronsUp, ChevronUp, Equal, type LucideIcon } from 'lucide-react';
import { Chip } from './Chip';
import type { Tone } from './tones';

const LOOKS: Readonly<Record<Priority, { tone: Tone; icon: LucideIcon }>> = {
  low: { tone: 'neutral', icon: ChevronDown },
  normal: { tone: 'blue', icon: Equal },
  high: { tone: 'amber', icon: ChevronUp },
  urgent: { tone: 'red', icon: ChevronsUp },
};

/** How soon an application should be reviewed, as its review rule says. */
export function PriorityBadge({ priority }: { priority: Priority }) {
  return (
    <Chip isOutlined {...LOOKS[priority]}>
      {PRIORITY_LABELS[priority]}
    </Chip>
  );
}
