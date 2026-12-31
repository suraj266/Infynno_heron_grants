import { randomBytes, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import {
  CreateBucketCommand,
  DeleteBucketCommand,
  ListBucketsCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createS3Storage } from '../../src/infrastructure/file-storage.js';
import { s3Endpoint } from './support/settings.js';

// LocalStack accepts any credentials, but the SDK insists on having some.
process.env.AWS_ACCESS_KEY_ID ??= 'test';
process.env.AWS_SECRET_ACCESS_KEY ??= 'test';

const config = { bucket: `test-${randomUUID()}`, region: 'eu-west-2', endpoint: s3Endpoint };
const storage = createS3Storage(config);
const client = new S3Client({
  region: config.region,
  endpoint: config.endpoint,
  forcePathStyle: true,
});

beforeAll(async () => {
  await client.send(new CreateBucketCommand({ Bucket: config.bucket }));
});

afterAll(async () => {
  await client.send(new DeleteBucketCommand({ Bucket: config.bucket }));
  const { Buckets: buckets = [] } = await client.send(new ListBucketsCommand({}));
  expect(buckets.map(({ Name }) => Name)).not.toContain(config.bucket);
  client.destroy();
  storage.close();
});

it('gives back exactly the bytes that were saved, as a stream and as a whole', async () => {
  const content = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0x0a]);
  await storage.save('a/file.pdf', content, 'application/pdf');

  const file = await storage.open('a/file.pdf');
  expect(file.sizeBytes).toBe(content.length);
  expect(await buffer(file.content)).toEqual(content);
  expect(await storage.read('a/file.pdf')).toEqual(content);

  await storage.remove('a/file.pdf');
  await expect(storage.open('a/file.pdf')).rejects.toThrow();
});

it('removes a file that is not there without complaint', async () => {
  await expect(storage.remove('nothing')).resolves.toBeUndefined();
});

it('saves a file that is larger than one part while it is being made', async () => {
  // S3 takes parts of 5 MB or more, so this needs three.
  const chunks = Array.from({ length: 11 }, () => randomBytes(1024 * 1024));

  await storage.saveStream('exports/big.csv', Readable.from(chunks), 'text/csv');

  expect((await storage.read('exports/big.csv')).equals(Buffer.concat(chunks))).toBe(true);
  await storage.remove('exports/big.csv');
});

it('saves nothing when making the file fails halfway, or takes too long', async () => {
  const controller = new AbortController();
  const large = randomBytes(6 * 1024 * 1024);
  async function* failHalfway() {
    yield large;
    await Promise.reject(new Error('The database is away'));
  }
  async function* neverEnd() {
    yield large;
    controller.abort();
    await new Promise(() => undefined);
  }

  const failed = storage.saveStream('exports/failed.csv', Readable.from(failHalfway()), 'text/csv');
  await expect(failed).rejects.toThrow('The database is away');
  const late = storage.saveStream(
    'exports/failed.csv',
    Readable.from(neverEnd()),
    'text/csv',
    controller.signal,
  );
  await expect(late).rejects.toThrow();
  await expect(storage.open('exports/failed.csv')).rejects.toThrow();
});
