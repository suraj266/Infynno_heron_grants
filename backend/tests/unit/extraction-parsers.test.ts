import { describe, expect, it } from 'vitest';
import { findAmounts, findRequestedAmount } from '../../src/features/extraction/parsers/amount.js';
import { findCharityNumber } from '../../src/features/extraction/parsers/charity-number.js';
import { beginsWithMonth, findDates } from '../../src/features/extraction/parsers/date.js';
import { findDuration } from '../../src/features/extraction/parsers/duration.js';
import { findContactEmail } from '../../src/features/extraction/parsers/email.js';
import { findName, findTitle } from '../../src/features/extraction/parsers/plain-text.js';

describe('amounts', () => {
  it.each([
    ['£24,000.00', 2_400_000],
    ['£24,000', 2_400_000],
    ['£ 24,000', 2_400_000],
    ['GBP 24,000', 2_400_000],
    ['(GBP) 24,000', 2_400_000],
    ['24,000 GBP', 2_400_000],
    ['24 000 pounds', 2_400_000],
    ['£24k', 2_400_000],
    ['£1.25m', 125_000_000],
    ['£2 million', 200_000_000],
    ['up to £5,000', 500_000],
    ['£19,999.50', 1_999_950],
    // In floating point, 1.15 * 100 is a little less than 115.
    ['£1.15', 115],
    ['£1.1k', 110_000],
  ])('reads %s', (text, minor) => {
    expect(findRequestedAmount(text, 'Amount', 'GBP')).toMatchObject({
      value: minor,
      certainty: 1,
      warning: null,
    });
  });

  it.each([
    ['€18.500,00', 'EUR', 1_850_000],
    ['18.500 €', 'EUR', 1_850_000],
    ['€18 500', 'EUR', 1_850_000],
    ['$35,000.00', 'USD', 3_500_000],
    ['US$ 35,000', 'USD', 3_500_000],
    ['$35,000', 'CAD', 3_500_000],
    ["CHF 12'000", 'CHF', 1_200_000],
    ['₹2,40,000', 'INR', 24_000_000],
  ])('reads %s in a round in %s', (text, currency, minor) => {
    expect(findRequestedAmount(text, 'Amount', currency)).toMatchObject({
      value: minor,
      certainty: 1,
      warning: null,
    });
  });

  it('is a little less sure without a currency', () => {
    expect(findRequestedAmount('24000', 'Amount', 'GBP')).toMatchObject({
      value: 2_400_000,
      certainty: 0.9,
      warning: null,
    });
  });

  it('takes the currency from the label', () => {
    expect(findRequestedAmount('24,000', 'Amount requested (£)', 'GBP')?.certainty).toBe(1);
    expect(findRequestedAmount('24,000', 'Amount in EUR', 'GBP')?.warning).toContain('EUR');
  });

  it('keeps an amount in another currency, with a warning', () => {
    const found = findRequestedAmount('€18,500', 'Funding sought', 'GBP');

    expect(found).toMatchObject({ value: 1_850_000, certainty: 0.7 });
    expect(found?.warning).toBe(
      'The PDF gives this amount in €, but the round is in GBP. It was not converted.',
    );
    expect(findRequestedAmount('US$ 100', 'Amount', 'CAD')?.warning).toContain('US$');
  });

  it('warns if there is more than one amount, or only a part of it', () => {
    const several = findRequestedAmount('£8,000 (total cost £12,000)', 'Amount', 'GBP');
    expect(several).toMatchObject({ value: 800_000, certainty: 0.8 });
    expect(several?.warning).toContain('more than one amount');

    const perYear = findRequestedAmount('£10,000 per year', 'Amount', 'GBP');
    expect(perYear).toMatchObject({ value: 1_000_000, certainty: 0.7 });
    expect(perYear?.warning).toContain('only a part of the time');
  });

  it.each([
    ['a phone number', '01632 960 118'],
    ['a year', '2027'],
    ['a sentence with a number', '12 volunteers will help'],
    ['zero', '£0.00'],
    ['more than any round has', '£99,999,999,999,999'],
    ['digits in broken groups', '24,0000'],
    ['a word', 'To be confirmed'],
    ['the values of two columns', '£2,000 £1,250'],
  ])('does not take %s for an amount', (_what, text) => {
    expect(findRequestedAmount(text, 'Amount', 'GBP')).toBeUndefined();
  });

  it('does not give a number the currency of the next one', () => {
    expect(findRequestedAmount('1156732 £9,750 12 months', 'Amount', 'GBP')?.value).toBe(975_000);
  });

  it('finds every amount in a text', () => {
    const text = 'Staff £6,200, materials £1,450 and travel £900';

    expect(findAmounts(text).map(({ minor }) => minor)).toEqual([620_000, 145_000, 90_000]);
  });
});

describe('dates', () => {
  it.each([
    ['2027-01-20', '2027-01-20'],
    ['2027/09/06', '2027-09-06'],
    ['9 February 2027', '2027-02-09'],
    ['11th January 2027', '2027-01-11'],
    ['the 1st of March 2027', '2027-03-01'],
    ['January 11, 2027', '2027-01-11'],
    ['Sept. 3rd, 2027', '2027-09-03'],
    ['11 Jan 2027', '2027-01-11'],
    ['11-Jan-2027', '2027-01-11'],
    ['Monday 5 July 2027', '2027-07-05'],
    ['20/01/2027', '2027-01-20'],
    ['20.01.2027', '2027-01-20'],
    ['3.4.2027', '2027-04-03'],
    ['07/15/2027', '2027-07-15'],
    ['05/05/2027', '2027-05-05'],
    ['29 February 2028', '2028-02-29'],
  ])('reads %s', (text, value) => {
    expect(findDates(text)).toMatchObject([{ value, certainty: 1, warning: null }]);
  });

  it('takes the day first if both numbers could be the month, with a warning', () => {
    const [date] = findDates('03/04/2027');

    expect(date).toMatchObject({ value: '2027-04-03', certainty: 0.7 });
    expect(date?.warning).toContain('"03/04/2027" was read with the day first');
  });

  it('takes the month first if we know this from another date', () => {
    expect(beginsWithMonth('From 07/15/2027')).toBe(true);
    expect(beginsWithMonth('From 15/07/2027')).toBe(false);
    expect(beginsWithMonth('From 03/04/2027')).toBe(false);
    expect(findDates('03/04/2027', true)).toMatchObject([{ value: '2027-03-04', certainty: 0.7 }]);
  });

  it.each(['January 2027', '01/2027'])('takes the first day of a month: %s', (text) => {
    const [date] = findDates(text);

    expect(date).toMatchObject({ value: '2027-01-01', certainty: 0.65 });
    expect(date?.warning).toContain('only the month');
  });

  it('is a little less sure about a year with two digits', () => {
    expect(findDates('20/01/27')).toMatchObject([{ value: '2027-01-20', certainty: 0.9 }]);
  });

  it('finds both ends of a period, also if they share a year', () => {
    expect(findDates('01.09.2027 – 31.08.2028').map(({ value }) => value)).toEqual([
      '2027-09-01',
      '2028-08-31',
    ]);
    expect(findDates('11 January to 30 June 2027').map(({ value }) => value)).toEqual([
      '2027-01-11',
      '2027-06-30',
    ]);
    expect(findDates('1 October to 31 March 2028').map(({ value }) => value)).toEqual([
      '2027-10-01',
      '2028-03-31',
    ]);
  });

  it.each([
    '31 February 2027',
    '29/02/2027',
    '32/01/2027',
    '2027-13-01',
    '20 January 1899',
    'DD/MM/YYYY',
    '01632 960 118',
    '1.5.2',
    'as soon as possible',
  ])('finds no date in "%s"', (text) => {
    expect(findDates(text)).toEqual([]);
  });
});

describe('durations', () => {
  it.each([
    ['12 months', 12],
    ['18 month', 18],
    ['a 12-month project', 12],
    ['1 year', 12],
    ['one year', 12],
    ['2 years', 24],
    ['Two years (24 months)', 24],
    ['1.5 years', 18],
    ['two and a half years', 30],
    ['1 year and 6 months', 18],
    ['eighteen months', 18],
    ['eighteen (18) months', 18],
    ['twenty-four months', 24],
    ['36 mths', 36],
  ])('reads %s', (text, months) => {
    expect(findDuration(text, 'Duration')).toMatchObject({
      value: months,
      certainty: 1,
      warning: null,
    });
  });

  it.each([
    ['52 weeks', 'Duration', 12, 'Rounded to whole months.'],
    ['90 days', 'Duration', 3, 'Rounded to whole months.'],
    ['6-12 months', 'Duration', 12, 'The PDF gives a range, and this is its upper end.'],
    ['18', 'Duration', 18, 'The PDF gives no unit, so this was read as months.'],
    [
      '1 October 2027 to 30 September 2028',
      'Duration',
      12,
      'Worked out from the start and end date.',
    ],
    ['January 2027 to June 2027', 'Duration', 6, 'Worked out from the start and end date.'],
  ])('reads %s with a warning', (text, label, months, warning) => {
    const found = findDuration(text, label);

    expect(found).toMatchObject({ value: months, warning });
    expect(found?.certainty).toBeLessThan(0.8);
  });

  it('takes the unit from the label', () => {
    expect(findDuration('18', 'Duration (months)')).toMatchObject({ value: 18, certainty: 1 });
    expect(findDuration('2', 'Length in years')).toMatchObject({ value: 24, certainty: 1 });
  });

  it.each(['to be agreed', '0 months', '200 years', 'phase 2'])(
    'finds no duration in "%s"',
    (text) => {
      expect(findDuration(text, 'Duration')).toBeUndefined();
    },
  );
});

describe('charity numbers', () => {
  it.each([
    ['1158803', '1158803'],
    ['No. 1158803 (England and Wales)', '1158803'],
    ['234567', '234567'],
    ['1158803-1', '1158803-1'],
    ['SC012345', 'SC012345'],
    ['sc 012345', 'SC012345'],
    ['NIC100123', 'NIC100123'],
  ])('reads %s', (text, value) => {
    expect(findCharityNumber(text)).toMatchObject({ value, certainty: 1, warning: null });
  });

  it('keeps a number from elsewhere, with a warning', () => {
    expect(findCharityNumber('CHY 20145')).toMatchObject({
      value: 'CHY 20145',
      certainty: 0.6,
      warning: "This doesn't look like a UK charity number.",
    });
  });

  it.each(['n/a', 'Not registered', '£1,158,803', '01632 960118', 'applied for in 2026'])(
    'finds no number in "%s"',
    (text) => {
      expect(findCharityNumber(text)).toBeUndefined();
    },
  );
});

describe('email addresses', () => {
  it.each([
    ['info@lanternreading.org.uk', 'info@lanternreading.org.uk'],
    ['Amira Khan <Amira.Khan@Example.org>', 'amira.khan@example.org'],
    ['Write to hive+grants@example.org.', 'hive+grants@example.org'],
  ])('reads %s', (text, value) => {
    expect(findContactEmail(text)).toMatchObject({ value, certainty: 1, warning: null });
  });

  it('is less sure about one of several addresses', () => {
    const found = findContactEmail('helen@example.org or finance@example.org');

    expect(found).toMatchObject({ value: 'helen@example.org', certainty: 0.7 });
    expect(found?.warning).toContain('more than one email address');
  });

  it.each(['Amira Khan', 'info@localhost', 'www.example.org', '@example'])(
    'finds no address in "%s"',
    (text) => {
      expect(findContactEmail(text)).toBeUndefined();
    },
  );
});

describe('names and titles', () => {
  it.each([
    ['Lantern  Reading Project', 'Lantern Reading Project'],
    ['Quayside Recovery Café', 'Quayside Recovery Café'],
    ["St. Mary's Church of England School P.T.A.", "St. Mary's Church of England School P.T.A."],
    ['Riverside Youth Trust (registered charity no. 1187654)', 'Riverside Youth Trust'],
    ['Riverside Youth Trust, Registered Charity 1187654', 'Riverside Youth Trust'],
    ['Riverside Youth Trust, a charity in the north of Leeds', 'Riverside Youth Trust'],
    ['Hollybrook Trust\n14 Mill Lane\nHollybrook', 'Hollybrook Trust'],
    ['Oakwell Night Shelter, registered charity 1187654', 'Oakwell Night Shelter'],
    ['Oakwell Trust Charity No. 1187654, 12 High Street', 'Oakwell Trust'],
    ['Oakwell Trust, a company limited by guarantee (no. 01234567)', 'Oakwell Trust'],
    ['Oakwell Trust, charity number SC012345', 'Oakwell Trust'],
    // These words and a number can be part of the name itself.
    ['Tideway Theatre Company 2010 Ltd', 'Tideway Theatre Company 2010 Ltd'],
    ['Hull Dance Company, Unit 4', 'Hull Dance Company, Unit 4'],
    ['The Phoenix Company (est. 1998)', 'The Phoenix Company (est. 1998)'],
    ['Friends of Charity Row 12', 'Friends of Charity Row 12'],
    ['Riverside Community Interest Company No 7', 'Riverside Community Interest Company No 7'],
  ])('reads the name in %j', (text, value) => {
    expect(findName(text)).toMatchObject({ value, certainty: 1, warning: null });
  });

  it.each([
    ['"After-school coding club"', 'After-school coding club'],
    ["Answer: Fix it, don't bin it", "Fix it, don't bin it"],
    ['– Harbour voices.', 'Harbour voices'],
  ])('reads the title in %j', (text, value) => {
    expect(findTitle(text)).toMatchObject({ value, certainty: 1, warning: null });
  });

  it.each([
    '',
    '-',
    'N/A',
    'none',
    'TBC',
    'To be confirmed',
    'Click or tap here to enter text',
    'Please select an option',
    '1158803',
  ])('ignores %j, because nobody has filled it in', (text) => {
    expect(findName(text)).toBeUndefined();
    expect(findTitle(text)).toBeUndefined();
  });

  it('does not take an address for a name', () => {
    expect(findName('info@example.org')).toBeUndefined();
    expect(findName('https://example.org')).toBeUndefined();
  });

  it('doubts a title that reads like a sentence, and refuses a whole paragraph', () => {
    expect(findTitle('We want to turn a corner of the playground into a garden')?.certainty).toBe(
      0.5,
    );
    expect(findTitle(`${'We will plant many trees here. '.repeat(6)}`)).toBeUndefined();
  });

  it('stays quick when a name repeats the words of a registration', () => {
    const start = performance.now();
    findName(`Small Trust ${'charity 1 '.repeat(10_000)}) end`);

    // Usually a few milliseconds. A pattern that tries every combination would take hours.
    expect(performance.now() - start).toBeLessThan(1_000);
  });

  it('doubts a name that the PDF cuts off', () => {
    expect(findName('Stonebridge Youth…')).toMatchObject({
      value: 'Stonebridge Youth…',
      certainty: 0.6,
      warning: 'The PDF shows only the beginning of this.',
    });
  });

  it('cuts what is too long between two words', () => {
    const found = findName('Friends '.repeat(40));

    expect(found?.value).toHaveLength(199);
    expect(found?.value).toMatch(/Friends$/);
    expect(found?.warning).toBe('Only the first 200 characters were kept.');
  });
});
