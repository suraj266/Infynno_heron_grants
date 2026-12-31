import { describe, expect, it } from 'vitest';
import type { LabelledField } from '../../src/features/extraction/labels.js';
import { matchLabel } from '../../src/features/extraction/match-label.js';

/** The fields that the label at the beginning of a text can mean. */
function fieldsOf(text: string): LabelledField[] {
  return matchLabel(text)?.meanings.map(({ field }) => field) ?? [];
}

describe('labels', () => {
  it.each<[LabelledField, string[]]>([
    [
      'applicantName',
      ['Applicant', 'Applicant name', 'Organisation', 'Name of organisation', 'Charity name'],
    ],
    [
      'charityNumber',
      ['Charity number', 'Registered charity no.', 'Charity no', 'Charity registration number'],
    ],
    ['projectTitle', ['Project title', 'Project', 'Project name', 'Title of project']],
    [
      'amountRequestedMinor',
      ['Amount requested', 'Funding sought', 'Grant requested', 'Total requested', 'Amount sought'],
    ],
    ['projectStartDate', ['Project start', 'Start date', 'Proposed start date', 'Commencement']],
    ['durationMonths', ['Duration', 'Project length', 'Length of project', 'Term']],
    ['contactEmail', ['Contact', 'Email', 'E-mail', 'Contact email', 'Email address']],
    ['programme', ['Programme', 'Funding programme', 'Theme']],
  ])('announce the field %s', (field, labels) => {
    for (const label of labels) {
      expect(fieldsOf(`${label}: something`), label).toEqual([field]);
    }
  });

  it.each([
    ['capitals', 'NAME OF ORGANISATION: Riverside'],
    ['American spelling', 'Organization name: Riverside'],
    ['words that change nothing', 'Please enter the full name of your organisation: Riverside'],
    ['a number in front', '3. Name of organisation: Riverside'],
    ['a letter in front', '(b) Name of organisation: Riverside'],
    ['a mark for required fields', 'Name of organisation*: Riverside'],
    ['a hint', 'Name of organisation (as registered): Riverside'],
    ['a question', 'What is the name of your organisation? Riverside'],
    ['a dash', 'Name of organisation – Riverside'],
    ['only a space', 'Name of organisation Riverside'],
  ])('are recognised with %s', (_what, text) => {
    expect(matchLabel(text)).toMatchObject({ rest: 'Riverside' });
    expect(fieldsOf(text)).toEqual(['applicantName']);
  });

  it('keep their hint, because it can name the unit', () => {
    expect(matchLabel('Duration (months): 18')).toMatchObject({
      label: 'Duration (months)',
      rest: '18',
    });
  });

  it('only take a unit or the name of the funder for a hint', () => {
    expect(matchLabel('Amount requested from the Heron Foundation: £500')?.rest).toBe('£500');
    expect(matchLabel('Amount requested in GBP 500')?.rest).toBe('500');
    expect(matchLabel('Project start in May 2027')?.rest).toBe('in May 2027');
  });

  it('are as long as possible', () => {
    expect(fieldsOf('Project: Coding club')).toEqual(['projectTitle']);
    expect(fieldsOf('Project start: 11 January 2027')).toEqual(['projectStartDate']);
    expect(fieldsOf('Project length: 18 months')).toEqual(['durationMonths']);
  });

  it.each([
    'Project manager: Amira Khan',
    'Project partner: Hollybrook School',
    'Organisation type: Charity',
    'Contact phone: 01632 960 118',
    'Total project cost: £12,000',
    "Applicant's address: 14 Mill Lane",
    'Name of contact person: Amira Khan',
  ])('do not mean a field if they go on: %s', (text) => {
    expect(fieldsOf(text)).toEqual([]);
  });

  it.each([
    'project costs are high in this area',
    'We contact every school in the town',
    'Projected income for next year',
    'Charity',
  ])('are not found in ordinary text: %s', (text) => {
    expect(matchLabel(text)).toBeUndefined();
  });

  it('are less certain with an unknown word in front', () => {
    const known = matchLabel('Organisation name: Riverside');
    const unknown = matchLabel('Partner organisation name: Riverside');

    expect(unknown?.meanings[0]?.certainty).toBeLessThan(
      (known?.meanings[0]?.certainty ?? 0) * 0.7,
    );
  });

  it('are less certain at the beginning of a longer question', () => {
    const match = matchLabel('When will the project start and how long will it last? 1 May 2027');

    expect(match).toMatchObject({ ending: 'colon', rest: '1 May 2027' });
    expect(match?.meanings[0]?.certainty).toBeLessThan(0.7);
  });
});
