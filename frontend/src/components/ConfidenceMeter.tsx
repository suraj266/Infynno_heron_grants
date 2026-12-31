import { confidenceLevel, type ConfidenceLevel } from '../lib/confidence';
import styles from './ConfidenceMeter.module.css';
import { toneClass, type Tone } from './tones';

const LOOKS: Readonly<Record<ConfidenceLevel, { words: string; bars: number; tone: Tone }>> = {
  high: { words: 'High confidence', bars: 3, tone: 'green' },
  medium: { words: 'Medium confidence', bars: 2, tone: 'amber' },
  low: { words: 'Low confidence', bars: 1, tone: 'red' },
  none: { words: 'Not found', bars: 0, tone: 'neutral' },
};

const BARS = [1, 2, 3];

/** How sure the system is about a value it read, from 0 (not found) to 1 (certain). */
export function ConfidenceMeter({ confidence }: { confidence: number }) {
  const { words, bars, tone } = LOOKS[confidenceLevel(confidence)];
  return (
    <span className={`${styles.meter} ${toneClass(tone)}`}>
      <span className={styles.bars} aria-hidden="true">
        {BARS.map((bar) => (
          <span key={bar} className={styles.bar} data-filled={bar <= bars} />
        ))}
      </span>
      {words}
      {confidence > 0 && ` (${confidence.toFixed(2)})`}
    </span>
  );
}
