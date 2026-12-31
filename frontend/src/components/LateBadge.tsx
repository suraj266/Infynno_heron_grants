import { ClockAlert } from 'lucide-react';
import { Chip } from './Chip';

/** Marks an application that was received at or after its round's closing time. */
export function LateBadge() {
  return (
    <Chip tone="red" icon={ClockAlert}>
      Late
    </Chip>
  );
}
