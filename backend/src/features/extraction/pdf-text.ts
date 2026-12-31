/** Gets the text out of a PDF with the program pdftotext (docs/decisions/009-reading-pdfs.md). */
import { execFile, type ExecFileException } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** A normal application takes far less than a second. */
const TIME_LIMIT_MS = 20_000;

/** A page of text is a few kilobytes. This also fits our MEDIUMTEXT column, which holds 16 MB. */
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;

/** The values are asked for on the first pages. What follows is usually an attached report. */
const MAX_PAGES = 50;

/** Exit codes of pdftotext. Poppler, which we use in production, and the older Xpdf share them. */
const CANNOT_OPEN = 1;
const COPYING_NOT_ALLOWED = 3;

/** This PDF can never be read, so trying again is pointless. The message is shown to people. */
export class UnreadablePdfError extends Error {
  override readonly name = 'UnreadablePdfError';
}

/** For tests. The defaults are right for everything else. */
interface PdfTextOptions {
  program?: string;
  timeLimitMs?: number;
}

/**
 * Returns the text of a PDF. The columns of the page are kept with spaces, so that a label and its
 * value stay on one line, even in a table.
 *
 * Throws an `UnreadablePdfError` if the file itself is the problem, also when it takes too long: a
 * file that needs this much more time than any other would need it at the next attempt too. Any
 * other error may be gone by then. When the signal is aborted, the program is stopped at once.
 */
export async function readPdfText(
  pdf: Buffer,
  signal: AbortSignal,
  { program = 'pdftotext', timeLimitMs = TIME_LIMIT_MS }: PdfTextOptions = {},
): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'heron-pdf-'));
  try {
    const file = join(folder, 'application.pdf');
    await writeFile(file, pdf, { signal });
    const text = await runPdfToText(program, file, timeLimitMs, signal);
    if (!/[\p{L}\p{N}]/u.test(text)) {
      throw new UnreadablePdfError(
        'No text was found in this PDF. It may be a scan or a photo. Please enter the values yourself.',
      );
    }
    return text;
  } finally {
    // On Windows a program that was just stopped can hold its file for a moment longer.
    await rm(folder, { recursive: true, force: true, maxRetries: 5 });
  }
}

/**
 * The PDF comes from a stranger, so whatever it does to pdftotext must stay there: a process of its
 * own with limits, without a shell, and without our environment variables, which hold passwords. It
 * only gets the PATH. That is no setting of ours, but the system needs it to find the program.
 */
function runPdfToText(
  program: string,
  file: string,
  timeLimitMs: number,
  signal: AbortSignal,
): Promise<string> {
  const args = ['-layout', '-enc', 'UTF-8', '-l', String(MAX_PAGES), file, '-'];
  const options = {
    encoding: 'utf8',
    env: { PATH: process.env.PATH },
    killSignal: 'SIGKILL',
    maxBuffer: MAX_OUTPUT_BYTES,
    signal,
    timeout: timeLimitMs,
    windowsHide: true,
  } as const;
  return new Promise((resolve, reject) => {
    execFile(program, args, options, (error, text, messages) => {
      if (error) reject(explainFailure(error, messages));
      else resolve(text);
    });
  });
}

/** Tells a file that can never be read apart from a failure that may be gone next time. */
function explainFailure(error: ExecFileException, messages: string): Error {
  if (error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
    return new UnreadablePdfError(
      'This PDF has far more text than an application. Please enter the values yourself.',
    );
  }
  if (error.code === COPYING_NOT_ALLOWED || /incorrect password/i.test(messages)) {
    return new UnreadablePdfError(
      'This PDF is protected with a password. Please enter the values yourself, or ask for a copy without one.',
    );
  }
  if (error.code === CANNOT_OPEN) {
    return new UnreadablePdfError(
      'This file is damaged or not a complete PDF. Please enter the values yourself, or ask for a new copy.',
    );
  }
  if (error.killed && error.name !== 'AbortError') {
    return new UnreadablePdfError(
      'This PDF takes too long to read. Please enter the values yourself.',
    );
  }
  return error;
}
