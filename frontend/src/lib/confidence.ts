/** How sure the system is about a value it read. `none` means that it found nothing. */
export type ConfidenceLevel = 'high' | 'medium' | 'low' | 'none';

/** Sorts a confidence from 0 to 1 by the kinds of evidence in docs/decisions/009-reading-pdfs.md. */
export function confidenceLevel(confidence: number): ConfidenceLevel {
  if (confidence >= 0.85) return 'high';
  if (confidence >= 0.6) return 'medium';
  return confidence > 0 ? 'low' : 'none';
}
