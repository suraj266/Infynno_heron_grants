import { Readable } from 'node:stream';
import { buffer } from 'node:stream/consumers';
import type { FileStorage } from '../../src/infrastructure/file-storage.js';

/** A file storage for tests, with a look inside. */
export interface MemoryStorage extends FileStorage {
  readonly files: ReadonlyMap<string, Buffer>;
}

/** Keeps files in memory, so that tests don't depend on S3. */
export function createMemoryStorage(): MemoryStorage {
  const files = new Map<string, Buffer>();

  function find(key: string): Buffer {
    const content = files.get(key);
    if (!content) throw new Error(`No file is stored under ${key}`);
    return content;
  }

  return {
    files,
    save(key, content) {
      files.set(key, content);
      return Promise.resolve();
    },
    async saveStream(key, content, _contentType, signal) {
      signal?.throwIfAborted();
      files.set(key, await buffer(content));
    },
    // `async`, so that a missing file rejects like the real storage, and doesn't throw at once.
    // eslint-disable-next-line @typescript-eslint/require-await
    async open(key) {
      const content = find(key);
      return { content: Readable.from([content]), sizeBytes: content.length };
    },
    // eslint-disable-next-line @typescript-eslint/require-await
    async read(key) {
      return find(key);
    },
    remove(key) {
      files.delete(key);
      return Promise.resolve();
    },
    close() {
      // Nothing is open.
    },
  };
}
