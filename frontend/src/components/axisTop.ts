/** Round numbers whose half is a round number too, for a line in the middle. */
const STEPS = [2, 4, 6, 8, 10];

/** The number at the top of a chart's axis: the first round one that the highest count fits under. */
export function axisTop(highest: number): number {
  let scale = 1;
  while (highest > 10 * scale) scale *= 10;
  return (STEPS.find((step) => step * scale >= highest) ?? 10) * scale;
}
