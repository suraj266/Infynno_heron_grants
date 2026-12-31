/**
 * Writes numbers in the text format that Prometheus reads:
 * https://prometheus.io/docs/instrumenting/exposition_formats/
 */

export type Labels = Readonly<Record<string, string | number>>;

/** One number, and what it is about. */
export interface Sample {
  labels?: Labels;
  value: number;
}

interface Metric {
  /** With its unit at the end, such as `http_request_duration_seconds`. */
  name: string;
  /** One line that says what it means. */
  help: string;
}

/** A number that goes up and down, such as the length of a queue. */
export function writeGauge(metric: Metric, samples: readonly Sample[]): string {
  return writeMetric(metric, 'gauge', samples);
}

/** A number that only goes up, and starts again at zero with the process. */
export function writeCounter(metric: Metric, samples: readonly Sample[]): string {
  return writeMetric(metric, 'counter', samples);
}

function writeMetric({ name, help }: Metric, type: string, samples: readonly Sample[]): string {
  const lines = samples.map(({ labels, value }) => writeLine(name, labels, value));
  return [...writeHead({ name, help }, type), ...lines, ''].join('\n');
}

/**
 * Counts how long things take, as how many took at most so long. Unlike an average, this can be
 * added up over several copies of the API, and still says how slow the slowest are.
 */
export class Histogram {
  private readonly series = new Map<string, { labels: Labels; counts: number[]; sum: number }>();

  /** The limits have to go up. What is above the last one is counted as well. */
  constructor(
    private readonly metric: Metric,
    private readonly limits: readonly number[],
  ) {}

  observe(labels: Labels, value: number): void {
    const key = writeLabels(labels);
    let entry = this.series.get(key);
    if (!entry) {
      entry = { labels, counts: Array<number>(this.limits.length + 1).fill(0), sum: 0 };
      this.series.set(key, entry);
    }
    const index = this.limits.findIndex((limit) => value <= limit);
    const bucket = index === -1 ? this.limits.length : index;
    entry.counts[bucket] = (entry.counts[bucket] ?? 0) + 1;
    entry.sum += value;
  }

  write(): string {
    const { name } = this.metric;
    const lines = writeHead(this.metric, 'histogram');
    for (const { labels, counts, sum } of this.series.values()) {
      // Each bucket also has everything that is in the ones before it.
      let count = 0;
      for (const [index, inBucket] of counts.entries()) {
        count += inBucket;
        const le = this.limits[index] ?? '+Inf';
        lines.push(writeLine(`${name}_bucket`, { ...labels, le }, count));
      }
      lines.push(writeLine(`${name}_sum`, labels, sum), writeLine(`${name}_count`, labels, count));
    }
    return [...lines, ''].join('\n');
  }
}

function writeHead({ name, help }: Metric, type: string): string[] {
  return [`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`];
}

function writeLine(name: string, labels: Labels = {}, value: number): string {
  return `${name}${writeLabels(labels)} ${value}`;
}

function writeLabels(labels: Labels): string {
  const pairs = Object.entries(labels).map(([name, value]) => `${name}="${escape(String(value))}"`);
  return pairs.length === 0 ? '' : `{${pairs.join(',')}}`;
}

function escape(text: string): string {
  return text.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n');
}
