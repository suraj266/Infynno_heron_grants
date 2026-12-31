import PDFDocument from 'pdfkit';

const MARGIN = 60;
const LINE_HEIGHT = 24;

/** The outline of a page, for a PDF that looks like a scan: something to see, but no text. */
const FRAME = [MARGIN, MARGIN, 300, 200] as const;

/**
 * Creates a PDF of one or more pages. `draw` adds whatever the test needs. With a password, the
 * file can only be opened by someone who knows it.
 */
export async function createPdf(
  draw: (document: PDFKit.PDFDocument) => void,
  password?: string,
): Promise<Buffer> {
  const document = new PDFDocument({ size: 'A4', margin: MARGIN, userPassword: password });
  const chunks: Buffer[] = [];
  document.on('data', (chunk: Buffer) => chunks.push(chunk));
  const isWritten = new Promise((resolve) => document.on('end', resolve));
  draw(document);
  document.end();
  await isWritten;
  return Buffer.concat(chunks);
}

/** A PDF with paragraphs, which wrap at the end of the line like in a letter. */
export function createTextPdf(paragraphs: readonly string[], password?: string): Promise<Buffer> {
  return createPdf((document) => {
    for (const paragraph of paragraphs) document.text(paragraph).moveDown();
  }, password);
}

/** A PDF with rows of cells. `columns` are the positions where the cells of a row begin. */
export function createTablePdf(
  rows: readonly (readonly string[])[],
  columns: readonly number[],
): Promise<Buffer> {
  return createPdf((document) => {
    rows.forEach((cells, row) => {
      cells.forEach((cell, index) => {
        document.text(cell, MARGIN + (columns[index] ?? 0), MARGIN + row * LINE_HEIGHT, {
          lineBreak: false,
        });
      });
    });
  });
}

/** A PDF with a drawing and nothing to read. */
export function createPdfWithoutText(): Promise<Buffer> {
  return createPdf((document) => {
    document.rect(...FRAME).stroke();
  });
}
