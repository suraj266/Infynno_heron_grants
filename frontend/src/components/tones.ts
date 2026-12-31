import styles from './tones.module.css';

/** The colours that chips and avatars come in. */
export const TONES = [
  'neutral',
  'blue',
  'purple',
  'amber',
  'green',
  'red',
  'teal',
  'pink',
] as const;
export type Tone = (typeof TONES)[number];

/** The class that sets `--tone-text` and `--tone-wash`, for a component to use in its styles. */
export function toneClass(tone: Tone): string {
  return styles[tone] ?? '';
}
