import type { LucideIcon } from 'lucide-react';
import styles from './IconTile.module.css';
import { toneClass, type Tone } from './tones';

interface IconTileProps {
  icon: LucideIcon;
  tone?: Tone;
}

/** An icon on a tinted square, to give a card something to be recognised by. Decoration only. */
export function IconTile({ icon: Icon, tone = 'blue' }: IconTileProps) {
  return (
    <span className={`${styles.tile} ${toneClass(tone)}`}>
      <Icon />
    </span>
  );
}
