import type { Request, RequestHandler, Response } from 'express';
import { Histogram, writeCounter, type Labels } from '../../infrastructure/prometheus.js';

/** In seconds. Most answers take a few milliseconds, and a report may take a second. */
const DURATION_LIMITS = [0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

/** The requests that this copy of the API has answered since it started. */
export interface RequestMetrics {
  /** Has to come before everything that answers requests. */
  middleware: RequestHandler;
  write(): string;
}

/** Starts counting requests. Every copy of the app has its own numbers. */
export function createRequestMetrics(): RequestMetrics {
  const totals = new Map<string, { labels: Labels; value: number }>();
  const durations = new Histogram(
    {
      name: 'http_request_duration_seconds',
      help: 'How long requests took, from their first byte to the end of the answer.',
    },
    DURATION_LIMITS,
  );

  function count(req: Request, res: Response, seconds: number): void {
    const { method } = req;
    const route = routeOf(req);
    // Whoever asked may have gone before the answer was complete.
    const status = res.writableFinished ? String(res.statusCode) : 'aborted';
    const key = `${method} ${route} ${status}`;
    const total = totals.get(key);
    if (total) total.value += 1;
    else totals.set(key, { labels: { method, route, status }, value: 1 });
    durations.observe({ method, route }, seconds);
  }

  return {
    middleware(req, res, next) {
      const startedAt = performance.now();
      res.once('close', () => count(req, res, (performance.now() - startedAt) / 1_000));
      next();
    },

    write() {
      const help = 'Requests that were answered.';
      const samples = [...totals.values()];
      return writeCounter({ name: 'http_requests_total', help }, samples) + durations.write();
    },
  };
}

/**
 * The address without what differs from one record to the next, such as `/api/rules/:id`. There is
 * one line for each of these, so what a client makes up must never become part of one.
 *
 * Express knows the pattern only from the last router on. What comes before it is where that router
 * is mounted, and that is never a pattern itself. Express takes it in any case, so we choose one.
 */
export function routeOf(req: Pick<Request, 'originalUrl' | 'route'>): string {
  const route = req.route as { path?: unknown } | undefined;
  // Nothing is at this address, or the request was refused before anyone looked.
  if (typeof route?.path !== 'string') return 'none';
  const pattern = segmentsOf(route.path);
  const address = segmentsOf(req.originalUrl.split('?')[0] ?? '');
  const mounted = address.slice(0, address.length - pattern.length).map((s) => s.toLowerCase());
  return `/${[...mounted, ...pattern].join('/')}`;
}

function segmentsOf(path: string): string[] {
  return path.split('/').filter((segment) => segment !== '');
}
