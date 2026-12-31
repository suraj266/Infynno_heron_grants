/**
 * Whole applications, as the text that pdftotext makes of them. Different versions of it set the
 * same table in different ways, so layouts that depend on this are tested here, and not with a PDF.
 */
import { describe, expect, it } from 'vitest';
import { extractValues } from '../../src/features/extraction/extract-values.js';

/** What the forms below say, each in its own way. */
const HOLLYBROOK = {
  applicantName: 'Hollybrook Allotment Society',
  charityNumber: '1156732',
  projectTitle: 'Raised beds for older gardeners',
  amountRequestedMinor: 975_000,
  projectStartDate: '2027-03-01',
  durationMonths: 12,
  contactEmail: 'hello@hollybrook.example',
};

/** Only the values, without how they were found. The round is in pounds. */
function readValues(text: string): Record<string, unknown> {
  const extracted = Object.entries(extractValues(text, 'GBP'));
  return Object.fromEntries(extracted.map(([field, { value }]) => [field, value]));
}

describe('a form is read when it has', () => {
  it.each([
    [
      'a colon behind every label',
      `
Organisation name: Hollybrook Allotment Society
Charity number: 1156732
Project title: Raised beds for older gardeners
Amount requested: £9,750
Start date: 1 March 2027
Duration: 12 months
Email: hello@hollybrook.example`,
    ],
    [
      'only a space behind the labels',
      `
Organisation name Hollybrook Allotment Society
Registered charity no. 1156732
Project title Raised beds for older gardeners
Amount requested £9,750
Start date 1 March 2027
Project length 12 months
Contact email hello@hollybrook.example`,
    ],
    [
      'a table with wide gaps',
      `
Name of organisation         Hollybrook Allotment Society

Registered charity number    1156732

Title of project             Raised beds for older gardeners

Total requested              £9,750.00

Proposed start date          01.03.2027

Length of project            1 year

E-mail address               hello@hollybrook.example`,
    ],
    [
      'two pairs on each line',
      `
Applicant: Hollybrook Allotment Society            Charity no: 1156732
Project: Raised beds for older gardeners           Term: 12 months
Funding sought: £9,750                             Start date: 2027-03-01
Phone: 01632 960 118                               Email: hello@hollybrook.example`,
    ],
    [
      'two pairs with only one space between them',
      `
Applicant: Hollybrook Allotment Society Charity number: 1156732
Project title: Raised beds for older gardeners
Start date: 1 March 2027 Duration: 12 months Amount requested: £9,750
Contact: hello@hollybrook.example`,
    ],
    [
      'the values below their labels',
      `
Organisation name

Hollybrook Allotment Society

Charity number
1156732

Project title
(at most 10 words)
Raised beds for older gardeners

Amount requested
£9,750

Project start date
1 March 2027

Project duration
12 months

Contact email
hello@hollybrook.example`,
    ],
    [
      'the values below their labels, in two columns',
      `
Organisation name                Charity number

Hollybrook Allotment Society     1156732

Project name                     Funding requested

Raised beds for older gardeners  £9,750

Start date                       Project duration

1 March 2027                     12 months

Email address                    Telephone

hello@hollybrook.example         01632 960 118`,
    ],
    [
      'a row of centred headers above the values',
      `
        Organisation          Charity no.                Project                Requested amount    Start date    Duration
 Hollybrook Allotment Society  1156732    Raised beds for older gardeners   £9,750        1 March 2027  12 months
Contact: hello@hollybrook.example`,
    ],
    [
      'numbered questions',
      `
Section A: About you
1. What is the name of your organisation?
Hollybrook Allotment Society
2. What is your charity number?
1156732
Section B: Your project
3. What is your project called?
Raised beds for older gardeners
4. How much money are you asking for?
£9,750
5. When will the project start?
1st March 2027
6. How long will it last?
Twelve months
7. What is your email address?
hello@hollybrook.example`,
    ],
    [
      'capitals, bullets, dashes and dotted lines',
      `
APPLICANT ................. Hollybrook Allotment Society
CHARITY NUMBER ____________ 1156732
• PROJECT TITLE – Raised beds for older gardeners
• AMOUNT REQUESTED – £9,750
\u25AA Start date \u2026\u2026\u2026 1 March 2027
- Duration - 12 months
\u2022 E-MAIL: hello@hollybrook.example`,
    ],
    [
      'lines between the cells',
      `
| Applicant        | Hollybrook Allotment Society    |
| Charity number   | 1156732                         |
| Project title    | Raised beds for older gardeners |
| Amount requested | £9,750                          |
| Project start    | 2027-03-01                      |
| Duration         | 12 months                       |
| Contact          | hello@hollybrook.example        |`,
    ],
    [
      'labels aligned on the right',
      `
        Charity name: Hollybrook Allotment Society
      Charity number: 1156732
        Project name: Raised beds for older gardeners
       Amount sought: £9,750
        Commencement: 1 March 2027
                Term: 12 months
              E-mail: hello@hollybrook.example`,
    ],
  ])('%s', (_layout, text) => {
    expect(readValues(text)).toMatchObject(HOLLYBROOK);
  });
});

it('reads the special characters that word processors use', () => {
  const text = [
    'Organisation\u00A0name:\u00A0St\u00A0Aidan\u2019s Hospice',
    'Project title:\tA \uFB01eld of wild\uFB02owers',
    'Amount requested: £\u202F9\u202F750\fDuration: a 12\u2011month project',
  ].join('\r\n');

  expect(readValues(text)).toMatchObject({
    applicantName: "St Aidan's Hospice",
    projectTitle: 'A field of wildflowers',
    amountRequestedMinor: 975_000,
    durationMonths: 12,
  });
});

describe('a table is read when', () => {
  const EXPECTED = {
    ...HOLLYBROOK,
    projectTitle:
      'Raised beds, a shared polytunnel and weekly gardening sessions for older residents',
  };

  it('long labels and values take several lines', () => {
    const text = `
Name of your     Hollybrook Allotment Society
organisation
Charity          1156732
registration
number
Title of your    Raised beds, a shared polytunnel
project          and weekly gardening sessions for
                 older residents
Amount of grant  £9,750
requested
Expected start   Monday 1 March 2027
date
Duration         12
(months)
Contact email    hello@hollybrook.example
address`;

    expect(readValues(text)).toMatchObject(EXPECTED);
  });

  it('the labels stand next to the middle of their values, and the other way round', () => {
    const text = `
 Name of your
                     Hollybrook Allotment Society
 organisation
 Registered charity
                     1156732
 number
                     Raised beds, a shared polytunnel
 Title of project    and weekly gardening sessions for
                     older residents
 Total amount
                     £9,750
 requested
 Start date          1 March 2027
 Length of project   1 year
 Contact email       hello@hollybrook.example`;

    expect(readValues(text)).toMatchObject(EXPECTED);
  });

  it('a label stands between the two lines of its value', () => {
    const text = `
 Applicant name:    Moorside Community Kitchen       Charity no:     1171556
                    Hot meals and a warm welcome
 Project title:                                      Email:          info@moorside.example
                    every weekday
                                                     Duration
 Start date:        2027-05-03                                       18
                                                     (months):
 Amount                                              Total project
                    27,300                                           41,000
 requested (£):                                      cost (£):`;

    expect(readValues(text)).toMatchObject({
      applicantName: 'Moorside Community Kitchen',
      charityNumber: '1171556',
      projectTitle: 'Hot meals and a warm welcome every weekday',
      amountRequestedMinor: 2_730_000,
      projectStartDate: '2027-05-03',
      durationMonths: 18,
      contactEmail: 'info@moorside.example',
    });
  });
});

describe('a table with headers is read when', () => {
  it('short values stand next to the middle of long ones', () => {
    const text = `
APPLICANT              REG. NO.    PROJECT                   REQUEST

Wren Valley Literacy               Storytelling in refugee
                       1101010                               £27,500.00
Trust                              centres

START                  DURATION    PROGRAMME                 EMAIL

14/06/2027             15 months   Education                 office@wrenvalley.example`;

    expect(readValues(text)).toEqual({
      applicantName: 'Wren Valley Literacy Trust',
      charityNumber: '1101010',
      projectTitle: 'Storytelling in refugee centres',
      amountRequestedMinor: 2_750_000,
      projectStartDate: '2027-06-14',
      durationMonths: 15,
      contactEmail: 'office@wrenvalley.example',
      programme: 'education',
    });
  });

  it('a header takes several lines, with the others next to its middle', () => {
    const text = `
                             Charity                                   Amount
 Applicant                                Project                                          Start Date     Duration
                             No.                                       Requested

 Ashdown Riding for the                   A new horse and a                                30 August      18
                             1077665                                   £26,300
 Disabled                                 covered school                                   2027           months

Contact: ashdown@rda.example
Last year we received £12,000. That project started on 4 September 2025 and lasted 9 months.`;

    expect(readValues(text)).toMatchObject({
      applicantName: 'Ashdown Riding for the Disabled',
      charityNumber: '1077665',
      projectTitle: 'A new horse and a covered school',
      amountRequestedMinor: 2_630_000,
      projectStartDate: '2027-08-30',
      durationMonths: 18,
      contactEmail: 'ashdown@rda.example',
    });
  });

  it('columns are so close that some headers and values look like one', () => {
    const text = `
Applicant       Charity number Project title   Total cost   Amount requested Start date   End date

Oak Hill Scouts 1123450           Night hike   £2,000       £1,250           19/03/2027 18/05/2027`;

    expect(readValues(text)).toMatchObject({
      charityNumber: '1123450',
      projectTitle: 'Night hike',
      amountRequestedMinor: 125_000,
      projectStartDate: '2027-03-19',
      durationMonths: 2,
    });
  });

  it('one of the values is in brackets', () => {
    const text = `
Applicant          Charity number   Project title     Amount requested

Hollybrook Trust   (none)           Raised beds       £9,750`;

    expect(readValues(text)).toMatchObject({
      applicantName: 'Hollybrook Trust',
      charityNumber: null,
      projectTitle: 'Raised beds',
      amountRequestedMinor: 975_000,
    });
  });

  it('it is a budget that ends with a total', () => {
    const text = `
What we need        Total cost     Our own funds  Amount requested
Climbing frame      £6,000         £1,500         £4,500
Soft surface        £3,000         £800           £2,200
Total               £9,000         £2,300         £6,700`;

    expect(readValues(text)).toMatchObject({ amountRequestedMinor: 670_000 });
  });
});

describe('a form is read when', () => {
  it('the colons have a column of their own', () => {
    const text = `
Applicant Name       : Hollybrook Allotment Society
Charity Number       : 1156732
Project Title        : Raised beds for older gardeners
Amount Requested : £ 9,750.00
Project Start Date   : 01-03-2027
Project Duration     : 12 Months
Contact Email        : Hello@Hollybrook.example`;

    expect(readValues(text)).toMatchObject(HOLLYBROOK);
  });

  it('its columns are so narrow that they break an email address', () => {
    const text = `
Name of            Westbrook Community   Registered     1145454
organisation       Transport             charity number
Title of project   Lifts to hospital     Amount of       £19,950
                   appointments          funding
                                         requested
Proposed start 1 February 2027           Length of       18 months
date                                     project
Name of            Femi Bankole          Contact email   bookings@westbrookct.exa
contact                                  address         mple`;

    expect(readValues(text)).toMatchObject({
      applicantName: 'Westbrook Community Transport',
      charityNumber: '1145454',
      projectTitle: 'Lifts to hospital appointments',
      amountRequestedMinor: 1_995_000,
      projectStartDate: '2027-02-01',
      durationMonths: 18,
      contactEmail: 'bookings@westbrookct.example',
    });
  });

  it('a help text stands between a label and its value', () => {
    const text = `
Organisation name
As shown on your governing document
Rowdy Rooks Rugby

Project title
(at most 10 words)
Rugby on wheels

Amount requested
Between £1,000 and £20,000
£9,900`;

    expect(readValues(text)).toMatchObject({
      applicantName: 'Rowdy Rooks Rugby',
      projectTitle: 'Rugby on wheels',
      amountRequestedMinor: 990_000,
    });
  });

  it('a title below its label sounds a little like a help text', () => {
    const text = `
Project title
Grow your own food in the raised beds behind the hall and
share it with the village

Amount requested
£500`;

    expect(readValues(text)).toMatchObject({
      projectTitle:
        'Grow your own food in the raised beds behind the hall and share it with the village',
      amountRequestedMinor: 50_000,
    });
  });

  it('a website stands below the email address', () => {
    const text = `
Email       ruth@cafe.example
            https://cafe.example
Duration    12 months`;

    expect(readValues(text)).toMatchObject({ contactEmail: 'ruth@cafe.example' });
  });

  it('one of its dates shows that all have the month first', () => {
    const text = `
Start Date: 04/03/2027
End Date: 04/13/2028`;

    expect(extractValues(text, 'USD')).toMatchObject({
      projectStartDate: {
        value: '2027-04-03',
        warning: '"04/03/2027" was read with the month first. Check that this is right.',
      },
      durationMonths: { value: 12 },
    });
  });

  it('it uses its own words', () => {
    const text = `
Who we are: Harbour Lights Choir
Our charity number is 1133557
How much we need: £6,800
When we want to begin: 4th October 2027
For how long: 9 months
How to reach us: choir@harbourlights.example`;

    expect(readValues(text)).toMatchObject({
      applicantName: 'Harbour Lights Choir',
      charityNumber: '1133557',
      amountRequestedMinor: 680_000,
      projectStartDate: '2027-10-04',
      durationMonths: 9,
      contactEmail: 'choir@harbourlights.example',
    });
  });

  it('it gives the start and the end in one line', () => {
    const text = `
Start / end: 1 April 2027 / 31 March 2028
Total cost of project: £18,000
Amount requested from us: £12,000`;

    expect(extractValues(text, 'GBP')).toMatchObject({
      projectStartDate: { value: '2027-04-01' },
      durationMonths: { value: 12, warning: 'Worked out from the start and end date.' },
      amountRequestedMinor: { value: 1_200_000 },
    });
  });

  it('every value stands below its label, so that each looks like the end of the one above', () => {
    const text = `
Name
     Paddles for people of every age
Amount
     £3,300
When will it start?
     10 May 2027
Email
     beth@kestrel.example`;

    expect(extractValues(text, 'GBP')).toMatchObject({
      amountRequestedMinor: { value: 330_000, sourceText: 'Amount: £3,300' },
      projectStartDate: { value: '2027-05-10' },
      contactEmail: { value: 'beth@kestrel.example', sourceText: 'Email: beth@kestrel.example' },
    });
  });
});

describe('a letter is read', () => {
  const LETTER = `
Northfield Carers Network
14 Mill Lane, Northfield

29 December 2026

Dear Trustees,

I am writing on behalf of Northfield Carers Network (registered charity number 1163308) to apply for a
grant of £31,200 towards our project "Time to Breathe", which offers respite breaks and counselling to
unpaid carers. Each break costs about £65.

The project will start on 12 April 2027 and will run for 24 months. Our income is about £140,000, and
we have supported carers for 15 years.

Please write to me at amira.khan@northfield.example or call 01632 960 118.`;

  it('from what its sentences say', () => {
    expect(readValues(LETTER)).toEqual({
      applicantName: 'Northfield Carers Network',
      charityNumber: '1163308',
      projectTitle: 'Time to Breathe',
      amountRequestedMinor: 3_120_000,
      projectStartDate: '2027-04-12',
      durationMonths: 24,
      contactEmail: 'amira.khan@northfield.example',
      programme: 'health',
    });
  });

  it('also if a sentence begins with the past', () => {
    const text =
      'The project was approved by our trustees and will start on 1 March 2027. We were given a ' +
      'room, so the work will last for 12 months.';

    expect(readValues(text)).toMatchObject({ projectStartDate: '2027-03-01', durationMonths: 12 });
  });

  it('with less confidence than a form', () => {
    const { amountRequestedMinor, projectStartDate, contactEmail } = extractValues(LETTER, 'GBP');

    expect(amountRequestedMinor.confidence).toBe(0.5);
    expect(projectStartDate.confidence).toBe(0.5);
    expect(contactEmail.confidence).toBe(0.5);
  });
});

it('warns when a letter asks for an amount per year', () => {
  const { amountRequestedMinor } = extractValues(
    'We are asking for £5,000 per year for our garden.',
    'GBP',
  );

  expect(amountRequestedMinor).toMatchObject({
    value: 500_000,
    warning: 'This looks like the amount for only a part of the time.',
  });
});

describe('a value is left empty', () => {
  const EMPTY = { value: null, confidence: 0, sourceText: null, warning: null };

  it('when the form is not filled in', () => {
    const text = `
Organisation name
Charity number     n/a
Project title      Click or tap here to enter text.
Amount requested   £
Start date         DD / MM / YYYY
Duration                months
Contact: Sam Okafor, 07700 900 143`;

    expect(extractValues(text, 'GBP')).toEqual({
      applicantName: EMPTY,
      charityNumber: EMPTY,
      projectTitle: EMPTY,
      amountRequestedMinor: EMPTY,
      projectStartDate: EMPTY,
      durationMonths: EMPTY,
      contactEmail: EMPTY,
      programme: {
        value: 'other',
        confidence: 0.1,
        sourceText: null,
        warning: 'No word in the PDF points to a programme.',
      },
    });
  });

  it('when only other amounts, dates and numbers are given', () => {
    const text = `
Application date: 12 December 2026
Amount requested: to be confirmed
Total project cost: £55,000
Phone: 01632 960118
Company number: 1234567
We started in 1998. Each session costs £85 and lasts 2 months for people aged 13 years.`;

    expect(extractValues(text, 'GBP')).toMatchObject({
      amountRequestedMinor: EMPTY,
      projectStartDate: EMPTY,
      durationMonths: EMPTY,
      charityNumber: EMPTY,
    });
  });

  it('when a table lists several of them, without a total', () => {
    const text = `
Activity               Start date        End date           Amount
Steelwork              3 May 2027        29 October 2027    £60,000
Survey                 1 March 2027      30 April 2027      £9,000`;

    expect(extractValues(text, 'GBP')).toMatchObject({
      amountRequestedMinor: EMPTY,
      projectStartDate: EMPTY,
      durationMonths: EMPTY,
    });
  });

  it('when a letter only mentions an earlier project', () => {
    const text = 'Our last project started on 4 September 2025 and lasted for 9 months.';

    expect(extractValues(text, 'GBP')).toMatchObject({
      projectStartDate: EMPTY,
      durationMonths: EMPTY,
    });
  });

  it('when the columns of a table have run together', () => {
    const text = `
Applicant  Project title Amount requested Start date Duration
Brightwater Sailing Trust Learn to sail £12,500  June 14, 2027 3 months`;

    // Nothing shows where the name ends, but the other values are clear by how they look.
    expect(readValues(text)).toMatchObject({
      applicantName: null,
      projectTitle: null,
      amountRequestedMinor: 1_250_000,
      projectStartDate: '2027-06-14',
      durationMonths: 3,
    });
  });
});

describe('the right value is chosen', () => {
  it('when a budget and other people come first', () => {
    const text = `
Budget
Item                  Amount
Artist fees           £6,200
Materials             £1,450
Total                 £7,650

Organisation          Paintbox Collective
Type of organisation  Charity
Contact name          Joanna Bright
Contact email         joanna@paintbox.example
Finance team          finance@paintbox.example

Project title         Murals for Market Street
Total project cost    £12,900
Grant requested       £8,550`;

    expect(readValues(text)).toMatchObject({
      applicantName: 'Paintbox Collective',
      projectTitle: 'Murals for Market Street',
      amountRequestedMinor: 855_000,
      contactEmail: 'joanna@paintbox.example',
      programme: 'arts_culture',
    });
  });

  it('when a title contains the name of another label', () => {
    const text = `
Applicant: The Big Project
Project title: Contact: a dance project for schools
Duration: 6 months`;

    expect(readValues(text)).toMatchObject({
      applicantName: 'The Big Project',
      durationMonths: 6,
    });
  });

  it('when the programme is named', () => {
    const { programme } = extractValues('Programme: Arts and culture\nProject: Coding', 'GBP');

    expect(programme).toMatchObject({ value: 'arts_culture', confidence: 0.95 });
  });
});

describe('the confidence is lower', () => {
  it('when a form gives two different values', () => {
    const { projectStartDate } = extractValues(
      'Start date: 1 March 2027\nProject start date: 1 April 2027',
      'GBP',
    );

    expect(projectStartDate).toMatchObject({
      value: '2027-03-01',
      confidence: 0.71,
      warning: 'The PDF also gives another value for this.',
    });
  });

  it('but not when it repeats the same one', () => {
    const { applicantName } = extractValues(
      'Applicant name: Riverside\nOrganisation: RIVERSIDE',
      'GBP',
    );

    expect(applicantName).toMatchObject({ value: 'Riverside', warning: null });
    expect(applicantName.confidence).toBeGreaterThan(0.9);
  });

  it('when an amount stands behind other words', () => {
    const { amountRequestedMinor } = extractValues(
      'Amount requested: to be agreed, about half of the £19,000 budget',
      'GBP',
    );

    expect(amountRequestedMinor).toMatchObject({ value: 1_900_000 });
    expect(amountRequestedMinor.confidence).toBeLessThan(0.7);
  });

  it('when only one of several addresses can be guessed', () => {
    const text = 'Write to helen@example.org or to finance@example.org.';

    expect(extractValues(text, 'GBP').contactEmail).toMatchObject({
      value: 'helen@example.org',
      confidence: 0.3,
      warning: 'The PDF has several email addresses, and this is the first.',
    });
  });
});

it('shows where each value was found', () => {
  const { charityNumber, durationMonths } = extractValues(
    'Registered charity no. 1172290\nDuration (months): 18',
    'GBP',
  );

  expect(charityNumber.sourceText).toBe('Registered charity no. 1172290');
  expect(durationMonths.sourceText).toBe('Duration (months): 18');
});

it.each([
  '1',
  'a@',
  'Aa ',
  '|',
  '.',
  ' ',
  'x\n',
  'Name of\n',
  'Start date  ',
  'Start date  Duration\n1 May  2\n',
])(
  'stays quick when a PDF repeats %j without end',
  (part) => {
    const start = performance.now();
    extractValues(part.repeat(200_000), 'GBP');

    // Usually far less. A rule that goes over the text again and again would take minutes.
    expect(performance.now() - start).toBeLessThan(15_000);
  },
  20_000,
);
