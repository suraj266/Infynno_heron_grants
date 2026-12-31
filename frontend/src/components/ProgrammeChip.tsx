import { type Programme, PROGRAMME_LABELS } from '@heron/shared';
import {
  GraduationCap,
  HeartPulse,
  House,
  Leaf,
  Palette,
  Shapes,
  type LucideIcon,
} from 'lucide-react';
import { Chip } from './Chip';
import type { Tone } from './tones';

const LOOKS: Readonly<Record<Programme, { tone: Tone; icon: LucideIcon }>> = {
  education: { tone: 'blue', icon: GraduationCap },
  health: { tone: 'pink', icon: HeartPulse },
  environment: { tone: 'green', icon: Leaf },
  arts_culture: { tone: 'purple', icon: Palette },
  community: { tone: 'amber', icon: House },
  other: { tone: 'neutral', icon: Shapes },
};

/** What a grant is for. Outlined, so that it isn't mistaken for a status beside it. */
export function ProgrammeChip({ programme }: { programme: Programme }) {
  return (
    <Chip isOutlined {...LOOKS[programme]}>
      {PROGRAMME_LABELS[programme]}
    </Chip>
  );
}
