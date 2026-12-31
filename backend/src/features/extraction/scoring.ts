/** Turns what was found into one value with an honest confidence. */
import type { ExtractedValue } from '@heron/shared';
import type { FoundValue } from './parsers/found-value.js';
import { cutAtWord } from './parsers/plain-text.js';

/** A value that could be the right one. */
export interface Reading<Value> {
  value: Value;
  /** From 0 to 1: how surely this is the value we look for. */
  confidence: number;
  sourceText: string;
  warning: string | null;
}

/** The source is shown next to its value, so it has to be short. */
const MAX_SOURCE_LENGTH = 300;

/** Another reading is a rival if it is nearly as good as the best one. */
const RIVAL_MARGIN = 0.2;
const HAS_RIVALS = 0.75;

/** `evidence` is how surely the place where a value was found means this field, from 0 to 1. */
export function toReading<Value>(
  { value, certainty, warning, text }: FoundValue<Value>,
  evidence = 1,
): Reading<Value> {
  return { value, confidence: certainty * evidence, sourceText: text, warning };
}

/**
 * Chooses the best reading from the first source that has any. If another one is nearly as good but
 * says something else, one of the two must be wrong, so the confidence goes down.
 */
export function chooseBest<Value>(
  readings: readonly Reading<Value>[],
  ...otherSources: (() => readonly Reading<Value>[])[]
): ExtractedValue<Value | null> {
  const [best, ...others] = readings.toSorted((a, b) => b.confidence - a.confidence);
  if (!best) {
    const [nextSource, ...rest] = otherSources;
    if (nextSource) return chooseBest(nextSource(), ...rest);
    return { value: null, confidence: 0, sourceText: null, warning: null };
  }

  const hasRivals = others.some(
    ({ value, confidence }) =>
      confidence > best.confidence - RIVAL_MARGIN && !isSameValue(value, best.value),
  );
  const confidence = best.confidence * (hasRivals ? HAS_RIVALS : 1);
  return {
    value: best.value,
    confidence: Math.round(confidence * 100) / 100,
    sourceText: cutAtWord(best.sourceText, MAX_SOURCE_LENGTH) || null,
    warning: best.warning ?? (hasRivals ? 'The PDF also gives another value for this.' : null),
  };
}

function isSameValue(a: unknown, b: unknown): boolean {
  return String(a).toLowerCase() === String(b).toLowerCase();
}
