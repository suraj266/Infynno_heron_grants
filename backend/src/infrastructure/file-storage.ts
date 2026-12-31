import type { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import type { StorageConfig } from '../config.js';

/** A slow answer is better than none, but a request must not wait for ever. */
const CONNECT_TIMEOUT_MS = 3_000;
const IDLE_TIMEOUT_MS = 20_000;

/** A stored file on its way out. */
export interface StoredFile {
  content: Readable;
  sizeBytes: number;
}

/**
 * Keeps files under a key that we choose. Everything goes through this, so that tests can use a
 * storage in memory, and only this file knows about S3.
 */
export interface FileStorage {
  /** Saves a file. Saving again under the same key replaces it. */
  save(key: string, content: Buffer, contentType: string): Promise<void>;
  /**
   * Saves a file of any size while it is being made, without holding all of it in memory. If it
   * fails or the signal is aborted, nothing is saved.
   */
  saveStream(
    key: string,
    content: Readable,
    contentType: string,
    signal?: AbortSignal,
  ): Promise<void>;
  /** Opens a file for sending on. Throws if there is none. */
  open(key: string): Promise<StoredFile>;
  /** Loads a whole file into memory. Throws if there is none. */
  read(key: string, signal?: AbortSignal): Promise<Buffer>;
  /** Removes a file. Removing one that isn't there is not an error. */
  remove(key: string): Promise<void>;
  /** Closes the connections. */
  close(): void;
}

/**
 * Keeps files in an S3 bucket. Without an endpoint this is Amazon's own S3, where the SDK finds
 * the credentials by itself, such as the role of the container.
 */
export function createS3Storage({ bucket, region, endpoint }: StorageConfig): FileStorage {
  const client = new S3Client({
    region,
    endpoint,
    // Amazon puts the bucket into the host name, which a local stand-in has no DNS name for.
    forcePathStyle: endpoint !== undefined,
    requestHandler: { connectionTimeout: CONNECT_TIMEOUT_MS, socketTimeout: IDLE_TIMEOUT_MS },
  });

  async function get(key: string, signal?: AbortSignal) {
    const { Body: body, ContentLength: sizeBytes } = await client.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
      { abortSignal: signal },
    );
    if (!body || sizeBytes === undefined) throw new Error('The storage sent no file');
    return { body, sizeBytes };
  }

  return {
    async save(key, content, contentType) {
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: content,
          ContentType: contentType,
        }),
      );
    },

    async saveStream(key, content, contentType, signal) {
      const upload = new Upload({
        client,
        params: { Bucket: bucket, Key: key, Body: content, ContentType: contentType },
        // One part of 5 MB at a time. The content takes longer to make than to send.
        queueSize: 1,
      });
      const abort = () => void upload.abort();
      signal?.throwIfAborted();
      signal?.addEventListener('abort', abort);
      try {
        await upload.done();
      } finally {
        signal?.removeEventListener('abort', abort);
        // After a failure, whatever makes the content must stop too.
        content.destroy();
      }
    },

    async open(key) {
      const { body, sizeBytes } = await get(key);
      // In Node, the SDK's body is a readable stream. Its type also covers browsers.
      return { content: body as Readable, sizeBytes };
    },

    async read(key, signal) {
      const { body } = await get(key, signal);
      return Buffer.from(await body.transformToByteArray());
    },

    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },

    close() {
      client.destroy();
    },
  };
}
