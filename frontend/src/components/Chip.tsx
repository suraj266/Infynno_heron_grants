import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './Chip.module.css';
import { toneClass, type Tone } from './tones';

interface ChipProps {
  tone?: Tone;
  icon?: LucideIcon;
  /** White with a thin edge, and only the icon in colour. For what isn't a status. */
  isOutlined?: boolean;
  /** The words. They have to say everything, because not everyone sees the colour. */
  children: ReactNode;
}

/** A short label in colour, such as the state of an application. */
export function Chip({ tone = 'neutral', icon: Icon, isOutlined = false, children }: ChipProps) {
  return (
    <span className={`${styles.chip} ${toneClass(tone)} ${isOutlined ? styles.outlined : ''}`}>
      {Icon && <Icon />}
      {children}
    </span>
  );
}
