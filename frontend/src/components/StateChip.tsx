import { STATE_LABELS, type ApplicationState } from '@heron/shared';
import { Chip } from './Chip';
import type { Tone } from './tones';

const TONES: Readonly<Record<ApplicationState, Tone>> = {
  submitted: 'neutral',
  eligibility: 'amber',
  in_review: 'blue',
  scored: 'purple',
  awarded: 'green',
  declined: 'red',
  disbursed: 'teal',
};

/** Where an application is in its workflow. */
export function StateChip({ state }: { state: ApplicationState }) {
  return <Chip tone={TONES[state]}>{STATE_LABELS[state]}</Chip>;
}
