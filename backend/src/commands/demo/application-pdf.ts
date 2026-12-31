/**
 * Draws the PDFs of the demo applications. Applicants use their own forms, so the same values can
 * be set in several ways, and the app reads each of them just like an uploaded file.
 */
import { formatMoney } from '@heron/shared';
import { DateTime } from 'luxon';
import PDFDocument from 'pdfkit';

/** How the values are set on the page. A scan is only a picture, so nothing can be read from it. */
export type PdfLayout = 'form' | 'table' | 'questions' | 'letter' | 'scan';

/** What the applicant writes. */
export interface PdfContent {
  applicant: string;
  charityNumber?: string;
  title: string;
  amountMinor: number;
  currency: string;
  /** Such as "2027-03-01". */
  startsOn: string;
  months: number;
  email: string;
  summary: string;
}

type Document = PDFKit.PDFDocument;

const MARGIN = 64;
const LABEL_WIDTH = 170;
const TITLE_SIZE = 18;
const TEXT_SIZE = 11;
const ROW_HEIGHT = 26;

const DRAW: Readonly<Record<PdfLayout, (document: Document, content: PdfContent) => void>> = {
  form: drawForm,
  table: drawTable,
  questions: drawQuestions,
  letter: drawLetter,
  scan: drawScan,
};

/** Creates the PDF of one application. */
export async function createApplicationPdf(
  layout: PdfLayout,
  content: PdfContent,
): Promise<Buffer> {
  const document = new PDFDocument({ size: 'A4', margin: MARGIN });
  const chunks: Buffer[] = [];
  document.on('data', (chunk: Buffer) => chunks.push(chunk));
  const isWritten = new Promise((resolve) => document.on('end', resolve));
  DRAW[layout](document, content);
  document.end();
  await isWritten;
  return Buffer.concat(chunks);
}

/** A label and its value on each line, like the first sample of the brief. */
function drawForm(document: Document, content: PdfContent): void {
  drawTitle(document, 'GRANT APPLICATION');
  document.text(`Applicant: ${content.applicant}`);
  if (content.charityNumber) document.text(`Charity number: ${content.charityNumber}`);
  document
    .text(`Project title: ${content.title}`)
    .text(`Amount requested: ${amountOf(content)}`)
    .text(`Project start: ${content.startsOn}`)
    .text(`Duration: ${content.months} months`)
    .text(`Contact: ${content.email}`);
  drawSummary(document, 'Summary', content);
}

/** Two columns between lines, with other names for the same values. */
function drawTable(document: Document, content: PdfContent): void {
  drawTitle(document, 'Application for funding');
  const rows = [
    ['Organisation name', content.applicant],
    ['Registered charity no.', content.charityNumber ?? 'Not registered'],
    ['Project', content.title],
    ['Funding sought', amountOf(content)],
    ['Start date', inWords(content.startsOn)],
    ['Project length', `${content.months} months`],
    ['Email', content.email],
  ] as const;
  const right = document.page.width - MARGIN;
  for (const [label, value] of rows) {
    const { y } = document;
    document.moveTo(MARGIN, y).lineTo(right, y).lineWidth(0.5).stroke('#94a3b8');
    document.text(label, MARGIN, y + 8, { lineBreak: false });
    document.text(value, MARGIN + LABEL_WIDTH, y + 8, { lineBreak: false });
    document.y = y + ROW_HEIGHT;
  }
  document.x = MARGIN;
  drawSummary(document, 'About the project', content);
}

/** Numbered questions with the answers below them. */
function drawQuestions(document: Document, content: PdfContent): void {
  drawTitle(document, 'Tell us about your project');
  const answers = [
    ['What is the name of your organisation?', content.applicant],
    ['What is your charity number?', content.charityNumber],
    ['What is your project called?', content.title],
    ['How much money are you asking for?', amountOf(content)],
    ['When will the project start?', inWords(content.startsOn)],
    ['How long will it last?', `${content.months} months`],
    ['What is your email address?', content.email],
  ].filter(([, answer]) => answer !== undefined);
  answers.forEach(([question, answer], index) => {
    document
      .text(`${index + 1}. ${question}`)
      .text(answer ?? '')
      .moveDown(0.5);
  });
  drawSummary(document, 'What will you do?', content);
}

/** Sentences, as in a letter to the trustees. */
function drawLetter(document: Document, content: PdfContent): void {
  const { applicant, charityNumber, title } = content;
  const charity = charityNumber ? ` (registered charity number ${charityNumber})` : '';
  const paragraphs = [
    'Dear Trustees,',
    `I am writing on behalf of ${applicant}${charity} to apply for a grant of ` +
      `${amountOf(content)} towards our project "${title}".`,
    content.summary,
    `The project will start on ${inWords(content.startsOn)} and run for ${content.months} months.`,
    `If you have any questions, please write to ${content.email}.`,
    'Yours faithfully,',
  ];
  document.fontSize(TEXT_SIZE);
  for (const paragraph of paragraphs) document.text(paragraph).moveDown();
}

/** Something to look at, as a scanner makes it: lines where the handwriting would be. */
function drawScan(document: Document): void {
  const right = document.page.width - MARGIN;
  document
    .rect(MARGIN, MARGIN, right - MARGIN, 640)
    .lineWidth(1)
    .stroke('#64748b');
  for (let line = 1; line <= 18; line += 1) {
    const y = MARGIN + line * 34;
    // Lines of different lengths look like writing.
    const end = right - 24 - ((line * 53) % 160);
    document
      .moveTo(MARGIN + 24, y)
      .bezierCurveTo(MARGIN + 120, y - 9, end - 120, y + 9, end, y)
      .lineWidth(2)
      .stroke('#334155');
  }
}

function drawTitle(document: Document, title: string): void {
  document.fontSize(TITLE_SIZE).text(title).moveDown().fontSize(TEXT_SIZE);
}

function drawSummary(document: Document, title: string, { summary }: PdfContent): void {
  document.moveDown().text(title).moveDown(0.5).text(summary);
}

function amountOf({ amountMinor, currency }: PdfContent): string {
  return formatMoney(amountMinor, currency);
}

function inWords(date: string): string {
  return DateTime.fromISO(date).setLocale('en-GB').toFormat('d MMMM yyyy');
}
