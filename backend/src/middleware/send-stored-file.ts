import { pipeline } from 'node:stream/promises';
import type { Response } from 'express';
import type { StoredFile } from '../infrastructure/file-storage.js';

interface FileHeaders {
  contentType: string;
  /** What the browser does with the file, and the name it gets. See `content-disposition.ts`. */
  disposition: string;
}

/** Answers with a file from the storage, which is read no faster than the client takes it. */
export async function sendStoredFile(
  res: Response,
  { content, sizeBytes }: StoredFile,
  { contentType, disposition }: FileHeaders,
): Promise<void> {
  res.set({
    'Content-Type': contentType,
    'Content-Length': String(sizeBytes),
    'Content-Disposition': disposition,
  });
  try {
    // If the storage fails halfway, this also cuts off the answer. The browser then knows that the
    // file is incomplete.
    await pipeline(content, res);
  } catch (error) {
    // `pipeline` leaves the file open if the client had gone before it could start.
    content.destroy();
    if (!hasClientLeft(error)) throw error;
  }
}

/** Closing a page while its file is loading is normal, and there is nobody left to answer. */
function hasClientLeft(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'ERR_STREAM_PREMATURE_CLOSE' || error.code === 'ERR_STREAM_UNABLE_TO_PIPE')
  );
}
