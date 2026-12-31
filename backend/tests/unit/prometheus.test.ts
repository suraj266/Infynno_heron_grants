import { describe, expect, it } from 'vitest';
import { routeOf } from '../../src/features/metrics/request-metrics.js';
import { Histogram, writeCounter, writeGauge } from '../../src/infrastructure/prometheus.js';

describe('the text format of Prometheus', () => {
  it('has a line for each sample, after what the metric means', () => {
    const metric = { name: 'jobs', help: 'Jobs by queue.' };
    const samples = [{ labels: { queue: 'email', status: 'dead' }, value: 3 }, { value: 0.5 }];

    expect(writeGauge(metric, samples)).toBe(
      [
        '# HELP jobs Jobs by queue.',
        '# TYPE jobs gauge',
        'jobs{queue="email",status="dead"} 3',
        'jobs 0.5',
        '',
      ].join('\n'),
    );
    expect(writeCounter(metric, [])).toBe('# HELP jobs Jobs by queue.\n# TYPE jobs counter\n');
  });

  it('escapes what would end a label early', () => {
    const text = writeGauge({ name: 'x', help: 'X.' }, [
      { labels: { a: 'back\\slash "quoted"\nnext' }, value: 1 },
    ]);
    expect(text).toContain('x{a="back\\\\slash \\"quoted\\"\\nnext"} 1\n');
  });

  it('adds up the buckets of a histogram, one series for each set of labels', () => {
    const histogram = new Histogram({ name: 'took_seconds', help: 'Time.' }, [0.1, 1]);
    for (const seconds of [0.05, 0.1, 0.5, 4]) histogram.observe({ route: '/a' }, seconds);
    histogram.observe({ route: '/b' }, 1);

    expect(histogram.write().split('\n')).toEqual([
      '# HELP took_seconds Time.',
      '# TYPE took_seconds histogram',
      'took_seconds_bucket{route="/a",le="0.1"} 2',
      'took_seconds_bucket{route="/a",le="1"} 3',
      'took_seconds_bucket{route="/a",le="+Inf"} 4',
      'took_seconds_sum{route="/a"} 4.65',
      'took_seconds_count{route="/a"} 4',
      'took_seconds_bucket{route="/b",le="0.1"} 0',
      'took_seconds_bucket{route="/b",le="1"} 1',
      'took_seconds_bucket{route="/b",le="+Inf"} 1',
      'took_seconds_sum{route="/b"} 1',
      'took_seconds_count{route="/b"} 1',
      '',
    ]);
  });
});

describe('the route of a request', () => {
  it.each([
    ['/api/rounds', '/', '/api/rounds'],
    ['/api/rounds/?page=2', '/', '/api/rounds'],
    ['/api/rules/12', '/:id', '/api/rules/:id'],
    ['/API//Rules/12', '/:id', '/api/rules/:id'],
    ['/api/rules/made-up?x=/a/b', '/:id', '/api/rules/:id'],
    [
      '/api/webhooks/3/deliveries/77/resend',
      '/:id/deliveries/:deliveryId/resend',
      '/api/webhooks/:id/deliveries/:deliveryId/resend',
    ],
  ])('of %s at %s is %s', (originalUrl, path, expected) => {
    expect(routeOf({ originalUrl, route: { path } })).toBe(expected);
  });

  it('never has what a client made up', () => {
    expect(routeOf({ originalUrl: '/wp-login.php', route: undefined })).toBe('none');
  });
});
