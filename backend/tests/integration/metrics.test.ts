/** `/metrics`: what monitoring reads from each copy of the API. */
import type { Express } from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../src/infrastructure/database.js';
import { openOwnDatabase, openUnreachableDatabase } from './support/resources.js';
import { createTestApp, signInNewUser } from './support/test-app.js';

/** The numbers are about the jobs of all organisations, so this file has a database of its own. */
let db: Database;

beforeAll(async () => {
  db = await openOwnDatabase('metrics');
});

/** The lines of a metric, without those that only explain it. */
async function readMetric(app: Express, name: string): Promise<string[]> {
  const response = await request(app).get('/metrics');
  expect(response.status).toBe(200);
  return response.text.split('\n').filter((line) => line.startsWith(name));
}

describe('the requests', () => {
  it('are counted by route and status, without ids or what clients make up', async () => {
    const { app } = await createTestApp({ db });
    const { cookie } = await signInNewUser(db, app, 'admin');
    await request(app).get('/api/rules').set('Cookie', cookie);
    await request(app).delete('/api/rules/41').set('Cookie', cookie);
    await request(app).patch('/api/rules/42').set('Cookie', cookie).send({ version: 1 });
    await request(app).get('/api/rules');
    await request(app).get('/wp-login.php');
    await request(app).get('/health/ready');

    expect((await readMetric(app, 'http_requests_total')).toSorted()).toEqual([
      'http_requests_total{method="DELETE",route="/api/rules/:id",status="204"} 1',
      'http_requests_total{method="GET",route="/api/rules",status="200"} 1',
      'http_requests_total{method="GET",route="none",status="401"} 1',
      'http_requests_total{method="GET",route="none",status="404"} 1',
      'http_requests_total{method="PATCH",route="/api/rules/:id",status="404"} 1',
      'http_requests_total{method="POST",route="/api/session",status="200"} 1',
    ]);
    const labels = 'method="GET",route="/api/rules"';
    expect(await readMetric(app, `http_request_duration_seconds_count{${labels}`)).toEqual([
      `http_request_duration_seconds_count{${labels}} 1`,
    ]);
  });
});

describe('the background work', () => {
  it('is shown for every queue, also an empty one, with how long it waits', async () => {
    const { app } = await createTestApp({ db });
    const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000);
    await db
      .insertInto('jobs')
      .values([
        { queue: 'email', payload: '{}', run_at: minutesFromNow(-10) },
        { queue: 'email', payload: '{}', run_at: minutesFromNow(5) },
        { queue: 'email', payload: '{}', status: 'dead' },
        { queue: 'webhook', payload: '{}', run_at: minutesFromNow(5) },
        { queue: 'export', payload: '{}', status: 'running' },
      ])
      .execute();

    const jobs = await readMetric(app, 'heron_jobs{');
    expect(jobs.filter((line) => !line.endsWith(' 0'))).toEqual([
      'heron_jobs{queue="email",status="ready"} 2',
      'heron_jobs{queue="email",status="dead"} 1',
      'heron_jobs{queue="webhook",status="ready"} 1',
      'heron_jobs{queue="export",status="running"} 1',
    ]);
    expect(jobs).toContain('heron_jobs{queue="extraction",status="ready"} 0');
    expect(await readMetric(app, 'heron_job_wait_seconds{queue="email"}')).toEqual([
      expect.stringMatching(/ 6\d\d(\.\d+)?$/),
    ]);
    expect(await readMetric(app, 'heron_job_wait_seconds{queue="webhook"}')).toEqual([
      'heron_job_wait_seconds{queue="webhook"} 0',
    ]);
  });
});

it('still answers without the database, and says that it is away', async () => {
  const { app } = await createTestApp({ db: openUnreachableDatabase() });
  await request(app).get('/wp-login.php');

  expect(await readMetric(app, 'heron_')).toEqual(['heron_database_up 0']);
  expect(await readMetric(app, 'http_requests_total')).toHaveLength(1);
});
