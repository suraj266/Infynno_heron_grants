/** Real PDFs, read with the program pdftotext, from the file to the values. */
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { extractValues } from '../../src/features/extraction/extract-values.js';
import { readPdfText, UnreadablePdfError } from '../../src/features/extraction/pdf-text.js';
import { createPdf, createPdfWithoutText, createTablePdf, createTextPdf } from '../support/pdf.js';

const NO_SIGNAL = new AbortController().signal;

async function readPdf(pdf: Buffer, roundCurrency = 'GBP') {
  return extractValues(await readPdfText(pdf, NO_SIGNAL), roundCurrency);
}

function readSample(name: string, roundCurrency = 'GBP') {
  return readFile(new URL(`../fixtures/${name}`, import.meta.url)).then((pdf) =>
    readPdf(pdf, roundCurrency),
  );
}

describe('the samples of the brief', () => {
  it('reads sample-1.pdf', async () => {
    const values = await readSample('sample-1.pdf');

    expect(values).toMatchObject({
      applicantName: { value: 'Lantern Reading Project', warning: null },
      charityNumber: { value: '1158803', warning: null },
      projectTitle: { value: 'Reading buddies for primary schools', warning: null },
      amountRequestedMinor: { value: 2_400_000, warning: null },
      projectStartDate: { value: '2027-01-20', warning: null },
      durationMonths: { value: 12, warning: null },
      contactEmail: { value: 'info@lanternreading.org.uk', warning: null },
      programme: { value: 'education', warning: null },
    });
    const { programme, ...exact } = values;
    for (const [field, { confidence }] of Object.entries(exact)) {
      expect(confidence, field).toBeGreaterThan(0.9);
    }
    expect(programme.confidence).toBeGreaterThan(0.6);
  });

  it('reads sample-2.pdf, with other labels and an amount in euros', async () => {
    const values = await readSample('sample-2.pdf');

    expect(values).toMatchObject({
      applicantName: { value: 'Meadowbank Bee Keepers', confidence: 0.95 },
      charityNumber: { value: '1172290', confidence: 0.95 },
      projectTitle: { value: 'Pollinator corridors in town parks', confidence: 0.8 },
      amountRequestedMinor: {
        value: 1_850_000,
        warning: 'The PDF gives this amount in €, but the round is in GBP. It was not converted.',
      },
      projectStartDate: { value: '2027-02-09', confidence: 0.95 },
      durationMonths: { value: 18, confidence: 0.95 },
      contactEmail: { value: 'hive@meadowbankbees.org', confidence: 0.95 },
      programme: { value: 'environment' },
    });
    expect(values.amountRequestedMinor.confidence).toBeLessThan(0.7);
  });

  it('has no doubt about the same amount in a round in euros', async () => {
    const { amountRequestedMinor } = await readSample('sample-2.pdf', 'EUR');

    expect(amountRequestedMinor).toMatchObject({
      value: 1_850_000,
      confidence: 0.95,
      warning: null,
    });
  });

  it('reads sample-3.pdf, with an accent and an amount in dollars', async () => {
    expect(await readSample('sample-3.pdf', 'USD')).toMatchObject({
      applicantName: { value: 'Quayside Recovery Café' },
      charityNumber: { value: '1188410' },
      projectTitle: { value: 'Peer support café for people in recovery' },
      amountRequestedMinor: { value: 3_500_000, warning: null },
      projectStartDate: { value: '2027-03-11' },
      durationMonths: { value: 24 },
      contactEmail: { value: 'team@quaysidecafe.org' },
      programme: { value: 'health' },
    });
  });
});

describe('other layouts', () => {
  const EXPECTED = {
    applicantName: { value: 'Hollybrook Allotment Society' },
    charityNumber: { value: '1156732' },
    projectTitle: { value: 'Raised beds for older gardeners' },
    amountRequestedMinor: { value: 975_000 },
    projectStartDate: { value: '2027-03-01' },
    durationMonths: { value: 12 },
    contactEmail: { value: 'hello@hollybrook.example' },
  };

  it('reads a table with labels on the left', async () => {
    const pdf = await createTablePdf(
      [
        ['Name of organisation', 'Hollybrook Allotment Society'],
        ['Registered charity number', '1156732'],
        ['Title of project', 'Raised beds for older gardeners'],
        ['Total amount requested', '£9,750.00'],
        ['Proposed start date', '1st March 2027'],
        ['Length of project', '1 year'],
        ['E-mail address', 'hello@hollybrook.example'],
      ],
      [0, 200],
    );

    expect(await readPdf(pdf)).toMatchObject(EXPECTED);
  });

  it('reads two pairs on each line', async () => {
    const pdf = await createTablePdf(
      [
        ['Applicant: Hollybrook Allotment Society', 'Charity no: 1156732'],
        ['Project: Raised beds for older gardeners', 'Term: 12 months'],
        ['Funding sought: GBP 9,750', 'Commencement: 01.03.2027'],
        ['Phone: 01632 960 118', 'Email: hello@hollybrook.example'],
      ],
      [0, 260],
    );

    expect(await readPdf(pdf)).toMatchObject(EXPECTED);
  });

  it('reads values below their labels', async () => {
    const pdf = await createTablePdf(
      [
        ['Organisation name', 'Charity number'],
        ['Hollybrook Allotment Society', '1156732'],
        ['Project name', 'Funding requested'],
        ['Raised beds for older gardeners', '£9,750'],
        ['Start date', 'Project duration'],
        ['1 March 2027', '12 months'],
        ['Email address', 'Telephone'],
        ['hello@hollybrook.example', '01632 960 118'],
      ],
      [0, 260],
    );

    expect(await readPdf(pdf)).toMatchObject(EXPECTED);
  });

  it('reads a table with a row of headers', async () => {
    const pdf = await createTablePdf(
      [
        ['Applicant', 'Charity no.', 'Amount requested', 'Start date', 'Duration'],
        ['Hollybrook Allotment Society', '1156732', '£9,750', '01.03.2027', '12 months'],
        ['Project title: Raised beds for older gardeners'],
        ['Contact: hello@hollybrook.example'],
      ],
      [0, 190, 265, 370, 435],
    );

    expect(await readPdf(pdf)).toMatchObject(EXPECTED);
  });

  it('reads numbered questions', async () => {
    const pdf = await createTextPdf([
      '1. What is the name of your organisation?\nHollybrook Allotment Society',
      '2. What is your charity number?\n1156732',
      '3. What is your project called?\nRaised beds for older gardeners',
      '4. How much money are you asking for?\n£9,750',
      '5. When will the project start?\n1 March 2027',
      '6. How long will it last?\nTwelve months',
      '7. What is your email address?\nhello@hollybrook.example',
    ]);

    expect(await readPdf(pdf)).toMatchObject(EXPECTED);
  });

  it('reads a letter, with less confidence', async () => {
    const pdf = await createTextPdf([
      'Dear Trustees,',
      'I am writing on behalf of Hollybrook Allotment Society (registered charity 1156732) to ask ' +
        'for a grant of £9,750 for our project "Raised beds for older gardeners".',
      'The work will start on 1 March 2027 and the project will run for 12 months. We have looked ' +
        'after our allotments for 40 years. Please write to hello@hollybrook.example.',
    ]);

    const values = await readPdf(pdf);

    expect(values).toMatchObject(EXPECTED);
    for (const { confidence } of Object.values(values)) expect(confidence).toBeLessThan(0.8);
  });

  it('joins a title that wraps onto the next line', async () => {
    const title =
      'Growing together: raised beds, a shared polytunnel and weekly gardening sessions for older ' +
      'residents of Hollybrook and the villages around it';
    const pdf = await createTextPdf([`Project title: ${title}`, 'Duration: 12 months']);

    expect(await readPdf(pdf)).toMatchObject({
      projectTitle: { value: title },
      durationMonths: { value: 12 },
    });
  });

  it('reads a box beside a text that mentions other amounts and dates', async () => {
    const pdf = await createPdf((document) => {
      const text =
        'Last year we received £12,000 from a trust and £5,500 from the council. That project ' +
        'started on 4 September 2025 and lasted for 9 months. ';
      document.fontSize(10).text(text.repeat(5), 60, 60, { width: 270 });
      const box = [
        ['Applicant', 'Hollybrook Allotment Society'],
        ['Charity number', '1156732'],
        ['Project', 'Raised beds for older gardeners'],
        ['Amount requested', '£9,750'],
        ['Start date', '1 March 2027'],
        ['Duration', '12 months'],
        ['Contact', 'hello@hollybrook.example'],
      ];
      document.text('', 370, 60);
      for (const [label = '', value = ''] of box) document.text(label).text(value).moveDown();
    });

    expect(await readPdf(pdf)).toMatchObject(EXPECTED);
  });

  it('takes the total of a budget, and not the first of its rows', async () => {
    const pdf = await createTablePdf(
      [
        ['Item', 'Total cost', 'Amount requested'],
        ['Timber and soil', '£9,000', '£7,500'],
        ['Tools', '£3,000', '£2,250'],
        ['Total', '£12,000', '£9,750'],
      ],
      [0, 180, 300],
    );

    expect((await readPdf(pdf)).amountRequestedMinor).toMatchObject({ value: 975_000 });
  });

  it('leaves out what is missing', async () => {
    const pdf = await createTextPdf([
      'Organisation name: The Lighthouse Project',
      'Charity number: n/a',
      'Project title: Friday night youth club',
      'Amount requested: TBC',
      'Start date:',
      'Duration:',
      'Contact: Sam Okafor, 07700 900 143',
      'Each session costs £85 and is open for 3 hours to people aged 13 to 17.',
    ]);

    expect(await readPdf(pdf)).toMatchObject({
      applicantName: { value: 'The Lighthouse Project' },
      charityNumber: { value: null, confidence: 0 },
      projectTitle: { value: 'Friday night youth club' },
      amountRequestedMinor: { value: null, confidence: 0 },
      projectStartDate: { value: null, confidence: 0 },
      durationMonths: { value: null, confidence: 0 },
      contactEmail: { value: null, confidence: 0 },
    });
  });
});

describe('a PDF that can never be read', () => {
  async function failureOf(pdf: Buffer, timeLimitMs?: number): Promise<unknown> {
    return readPdfText(pdf, NO_SIGNAL, { timeLimitMs }).catch((error: unknown) => error);
  }

  it('has no text, like a scan', async () => {
    const error = await failureOf(await createPdfWithoutText());

    expect(error).toBeInstanceOf(UnreadablePdfError);
    expect(error).toHaveProperty('message', expect.stringContaining('No text was found'));
  });

  it('is damaged', async () => {
    const error = await failureOf(Buffer.from('%PDF-1.7\nThis was cut off'));

    expect(error).toBeInstanceOf(UnreadablePdfError);
    expect(error).toHaveProperty('message', expect.stringContaining('damaged'));
  });

  it('is protected with a password', async () => {
    const error = await failureOf(await createTextPdf(['Applicant: Riverside'], 'secret'));

    expect(error).toBeInstanceOf(UnreadablePdfError);
    expect(error).toHaveProperty('message', expect.stringContaining('password'));
  });

  it('takes too long, because it would at every attempt', async () => {
    const error = await failureOf(await createTextPdf(['Applicant: Riverside']), 1);

    expect(error).toBeInstanceOf(UnreadablePdfError);
    expect(error).toHaveProperty('message', expect.stringContaining('takes too long'));
  });
});

describe('a failure that may be gone next time', () => {
  it('is reported when the program is missing', async () => {
    const pdf = await createTextPdf(['Applicant: Riverside']);

    const reading = readPdfText(pdf, NO_SIGNAL, { program: 'no-such-program' });

    await expect(reading).rejects.toThrow('ENOENT');
    await expect(reading).rejects.not.toBeInstanceOf(UnreadablePdfError);
  });

  it('is reported when the job has to stop', async () => {
    const pdf = await createTextPdf(['Applicant: Riverside']);
    const controller = new AbortController();

    const reading = readPdfText(pdf, controller.signal);
    controller.abort();

    await expect(reading).rejects.toThrow('aborted');
    await expect(reading).rejects.not.toBeInstanceOf(UnreadablePdfError);
  });
});
