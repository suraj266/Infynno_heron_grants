/**
 * Reads an upload form with one PDF (docs/decisions/010-files.md). It is kept apart from the
 * routes, because the web app and the public API accept the same file with other fields around it.
 */
import { MAX_UPLOAD_BYTES } from '@heron/shared';
import type { Request, RequestHandler } from 'express';
import multer from 'multer';
import { AppError, invalidFields } from '../../errors.js';

const FILE_FIELD = 'file';

/** The public API has the most fields besides the file: the round and an external reference. */
const MAX_TEXT_FIELDS = 2;
const MAX_TEXT_BYTES = 1_000;

/** What the column `original_filename` can hold. */
const MAX_FILENAME_LENGTH = 255;

/** PDF readers accept other bytes before the signature, but only this many. */
const SIGNATURE_AREA_BYTES = 1_024;
const PDF_SIGNATURE = '%PDF-';

/** An uploaded file that really is a PDF. */
export interface ReceivedPdf {
  /** As the uploader named it, so never trust it. */
  filename: string;
  content: Buffer;
}

const readForm = multer({
  storage: multer.memoryStorage(),
  // By default file names are read as Latin-1, which turns "Café" into "CafÃ©".
  defParamCharset: 'utf8',
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
    fields: MAX_TEXT_FIELDS,
    parts: MAX_TEXT_FIELDS + 1,
    fieldSize: MAX_TEXT_BYTES,
    fieldNestingDepth: 0,
  },
}).single(FILE_FIELD);

/**
 * Reads the form: its text fields into `req.body`, and its file into memory. Check permissions
 * before this, so that nobody else can make us read 10 MB.
 */
export const receivePdf: RequestHandler = (req, res, next) => {
  void readForm(req, res, (error: unknown) => {
    if (error === undefined) next();
    else next(toAppError(error));
  });
};

/** The PDF of a request that has passed `receivePdf`. Throws if the file is missing or not a PDF. */
export function receivedPdf(req: Request): ReceivedPdf {
  if (!req.file) throw invalidFields({ [FILE_FIELD]: 'Choose a PDF file' });
  const { originalname, buffer: content } = req.file;
  if (content.length === 0) throw invalidFields({ [FILE_FIELD]: 'This file is empty' });
  // Whatever its name or type says. Those are only what the uploader claims.
  if (!content.subarray(0, SIGNATURE_AREA_BYTES).includes(PDF_SIGNATURE)) {
    throw new AppError('unsupported', 'not_a_pdf', 'This file is not a PDF');
  }
  return { filename: shorten(originalname, MAX_FILENAME_LENGTH), content };
}

/** While a form is being read, everything that goes wrong is in what the client sent. */
function toAppError(error: unknown): AppError {
  const code = error instanceof multer.MulterError ? error.code : undefined;
  if (code === 'LIMIT_FILE_SIZE') {
    return new AppError(
      'too_large',
      'file_too_large',
      'This file is larger than 10 MB, which is the most we accept',
    );
  }
  if (code === 'LIMIT_FILE_COUNT' || code === 'LIMIT_UNEXPECTED_FILE') {
    return invalidFields({ [FILE_FIELD]: `Send exactly one file, in the field "${FILE_FIELD}"` });
  }
  return new AppError('malformed', 'malformed_request', 'The upload could not be read');
}

/** Cuts a text by whole characters, as MySQL counts them. `slice` could cut an emoji in half. */
function shorten(text: string, maxLength: number): string {
  return [...text].slice(0, maxLength).join('');
}
