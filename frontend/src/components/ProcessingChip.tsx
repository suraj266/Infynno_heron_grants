import type { ProcessingStatus } from '@heron/shared';
import { CircleAlert, CircleCheck, Clock, ScanText, type LucideIcon } from 'lucide-react';
import { PROCESSING_LABELS } from '../lib/labels';
import { Chip } from './Chip';
import type { Tone } from './tones';

const LOOKS: Readonly<Record<ProcessingStatus, { tone: Tone; icon: LucideIcon }>> = {
  queued: { tone: 'neutral', icon: Clock },
  processing: { tone: 'blue', icon: ScanText },
  done: { tone: 'green', icon: CircleCheck },
  failed: { tone: 'red', icon: CircleAlert },
};

/** How far the system is with reading an application's PDF. */
export function ProcessingChip({ status }: { status: ProcessingStatus }) {
  return <Chip {...LOOKS[status]}>{PROCESSING_LABELS[status]}</Chip>;
}
