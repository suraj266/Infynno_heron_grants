/** Numbers are written the British way everywhere, as dates are. */
const LOCALE = 'en-GB';

/** A whole number with separators, such as "12,345". */
export function formatCount(count: number): string {
  return count.toLocaleString(LOCALE);
}

/** A short form for the axis of a chart: "200k" for numbers of 10,000 and more. */
export function formatCompact(count: number): string {
  if (count < 10_000) return formatCount(count);
  return count.toLocaleString(LOCALE, { notation: 'compact' });
}

/** How much of the whole something is, such as "67%". The whole must not be 0. */
export function formatShare(part: number, whole: number): string {
  return (part / whole).toLocaleString(LOCALE, { style: 'percent' });
}
