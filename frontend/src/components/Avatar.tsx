import styles from './Avatar.module.css';
import { toneClass, TONES, type Tone } from './tones';

/** A person's initials in a circle. Decoration only: their name has to be beside it. */
export function Avatar({ name }: { name: string }) {
  return (
    <span className={`${styles.avatar} ${toneClass(toneFor(name))}`} aria-hidden="true">
      {initialsOf(name)}
    </span>
  );
}

/** The first letters of the first and last name: "Amara Ngozi Okafor" becomes "AO". */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/);
  const firstAndLast = words.length > 1 ? [words.at(0), words.at(-1)] : words;
  // Spread, because some letters take up two places in a string.
  return firstAndLast
    .map((word = '') => [...word][0] ?? '')
    .join('')
    .toUpperCase();
}

/** The same tone for a name everywhere, so that people become easy to recognise. */
function toneFor(name: string): Tone {
  const sum = [...name].reduce((total, letter) => total + (letter.codePointAt(0) ?? 0), 0);
  return TONES[sum % TONES.length] ?? 'neutral';
}
